import { Renderer, Camera, Transform, Texture, Program, Mesh, RenderTarget, Geometry } from 'ogl';

const VERTEX_SHADER = `
  attribute vec2 position;
  attribute vec2 uv;
  attribute vec3 instancePosition; // x, y (grid indices), z (scale)
  
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  uniform vec2 uGridColsRows; // e.g. 100.0, 100.0
  uniform vec2 uResolution; // canvas res
  uniform float uBaseShapeScale; 
  uniform float uRotation;
  
  varying vec2 vUv;
  varying vec2 vTexUv;
  varying vec3 vInstProps;
  
  void main() {
    vUv = uv;
    vInstProps = instancePosition;

    // Which cell are we in
    vec2 cell = instancePosition.xy;
    
    // UV mappings for sampling the source texture
    // Center of the cell
    vTexUv = (cell + 0.5) / uGridColsRows;
    
    // Scale instance
    // Instead of doing dynamic scale based on brightness here, we can do it in fragment shader using UV scaling,
    // but doing it in vertex shader requires texture sampling in vertex.
    // WebGL2 allows vertex texture fetch easily, but let's do UV scaling in fragment for smooth shape scaling!
    
    // The position is currently a quad from -0.5 to 0.5.
    // We scale it by the cell size and place it at the right position in the screen.
    vec2 pos = position;
    
    // Apply global rotation
    if (uRotation != 0.0) {
      float c = cos(uRotation);
      float s = sin(uRotation);
      mat2 m = mat2(c, -s, s, c);
      pos = m * pos;
    }
    
    // Base scale per grid cell space
    vec2 cellSize = vec2(2.0, 2.0) / uGridColsRows; // NDC is -1 to 1, so width 2
    
    // Apply the instance position
    vec2 cellOffset = cell * cellSize - vec2(1.0, 1.0) + (cellSize * 0.5); // Center of cell
    
    // Aspect ratio correction for the quad itself? 
    // We want square shapes mostly.
    float targetGridRatio = uGridColsRows.x / uGridColsRows.y;
    float screenRatio = uResolution.x / uResolution.y;
    // We'll manage aspect ratio uniformly
    
    gl_Position = vec4(cellOffset + pos * cellSize * uBaseShapeScale, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision highp float;
  
  uniform sampler2D uSourceTexture;
  uniform sampler2D uAtlasTexture;
  uniform float uInvert;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uMidtoneScale;
  uniform float uTime;
  
  varying vec2 vUv;
  varying vec2 vTexUv;
  varying vec3 vInstProps;
  
  // Atlas config
  const float TILE_COUNT = 7.0;
  
  void main() {
    // 1. Sample source image brightness
    vec4 srcColor = texture2D(uSourceTexture, vTexUv);
    float luma = dot(srcColor.rgb, vec3(0.299, 0.587, 0.114));
    
    if (uInvert > 0.5) {
      luma = 1.0 - luma;
    }
    
    // 2. Map luma to 0..6 integer index
    float tierRaw = luma * (TILE_COUNT - 1.0);
    float tier = floor(tierRaw + 0.5);
    
    // 3. Dynamic scaling for mid-tones!
    // We want shapes to slightly scale down based on their decimal portion of luma
    // to create an organic flow.
    float fraction = fract(tierRaw);
    float scaleMod = 1.0;
    if (uMidtoneScale > 0.0) {
      // In midtones, jitter the scale smoothly
      scaleMod = 1.0 - abs(fraction - 0.5) * uMidtoneScale;
    }
    
    // Adjust local UV for scaling
    // base vUv is 0..1
    vec2 localUv = (vUv - 0.5) / scaleMod + 0.5;
    
    // If UV goes out of 0..1 range, discard to avoid sampling neighboring tiles
    // Actually our tiles are fully bordered by 0.
    if (localUv.x < 0.0 || localUv.x > 1.0 || localUv.y < 0.0 || localUv.y > 1.0) {
       discard; 
    }
    
    // 4. Sample atlas
    // Atlas has 7 tiles horizontally
    vec2 atlasUv = localUv * vec2(1.0 / TILE_COUNT, 1.0) + vec2(tier / TILE_COUNT, 0.0);
    
    vec4 shapeColor = texture2D(uAtlasTexture, atlasUv);
    
    if (shapeColor.a < 0.1 && shapeColor.r < 0.1) {
      discard; // Transparent/Black parts of shapes are discarded to see background
    }
    
    // 5. Stylize color
    // We map brightness to a gradient and multiply by the shape color
    vec3 finalColor = mix(uColorA, uColorB, luma);
    
    // Add a slight noise for the 'hand of the artist'
    float noise = fract(sin(dot(vInstProps.xy, vec2(12.9898, 78.233))) * 43758.5453);
    finalColor += noise * 0.03;
    
    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

export interface DitherConfig {
  resolutionX: number;
  resolutionY: number;
  invert: boolean;
  colorA: string;
  colorB: string;
  midtoneScale: number;
  baseScale: number;
  rotation: number;
  shapeSet: 'geometric' | 'ascii' | 'minimal' | 'blocks' | 'crosshatch' | 'cellular' | 'halftone';
  asciiChars: string;
}

export class DitherEngine {
  renderer: Renderer;
  gl: WebGL2RenderingContext;
  camera: Camera;
  scene: Transform;
  program: Program;
  mesh: Mesh;
  
  sourceTexture: Texture;
  atlasTexture: Texture;
  
  gridCols = 100;
  gridRows = 100;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer({
      canvas,
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      alpha: true,
      antialias: false, // Performance
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true
    });
    this.gl = this.renderer.gl;
    
    this.camera = new Camera(this.gl, { left: -1, right: 1, bottom: -1, top: 1, near: 0, far: 1 });
    this.scene = new Transform();
    
    // Textures
    this.sourceTexture = new Texture(this.gl, { generateMipmaps: false, wrapS: this.gl.CLAMP_TO_EDGE, wrapT: this.gl.CLAMP_TO_EDGE });
    this.atlasTexture = new Texture(this.gl, { generateMipmaps: true, wrapS: this.gl.CLAMP_TO_EDGE, wrapT: this.gl.CLAMP_TO_EDGE });
    
    this.createAtlas();
    this.initGeometry();
  }
  
  private createAtlas(style: 'geometric' | 'ascii' | 'minimal' | 'blocks' | 'crosshatch' | 'cellular' | 'halftone' = 'geometric', asciiChars = '@#S%?*.') {
    const size = 128;
    const cols = 7;
    const canvas = document.createElement('canvas');
    canvas.width = size * cols;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    
    const drawTile = (index: number, drawFn: (c: CanvasRenderingContext2D) => void) => {
      ctx.save();
      ctx.translate(index * size, 0);
      ctx.translate(size / 2, size / 2);
      drawFn(ctx);
      ctx.restore();
    };

    if (style === 'geometric') {
      drawTile(0, c => c.fillRect(-50, -50, 100, 100)); // Solid Square
      drawTile(1, c => c.fillRect(-40, -40, 80, 80));   // Smaller Square
      drawTile(2, c => { c.beginPath(); c.arc(0,0, 40, 0, Math.PI*2); c.fill(); }); // Circle
      drawTile(3, c => { c.lineWidth = 16; c.beginPath(); c.moveTo(-40, 40); c.lineTo(40, -40); c.stroke(); }); // Diagonal
      drawTile(4, c => { c.lineWidth = 12; c.beginPath(); c.arc(0,0, 24, 0, Math.PI*2); c.stroke(); }); // Ring
      drawTile(5, c => { c.lineWidth = 6; c.strokeRect(-12, -12, 24, 24); }); // Tiny square outline
      drawTile(6, c => c.fillRect(-3, -3, 6, 6)); // Dot
    } else if (style === 'ascii') {
      ctx.font = 'bold 90px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const chars = asciiChars.padEnd(7, ' ').split('').slice(0, 7);
      chars.forEach((char, i) => drawTile(i, c => c.fillText(char, 0, 0)));
    } else if (style === 'minimal') {
      drawTile(0, c => { c.lineWidth = 32; c.beginPath(); c.moveTo(-50, -50); c.lineTo(50, 50); c.stroke(); });
      drawTile(1, c => { c.lineWidth = 24; c.beginPath(); c.moveTo(-40, -40); c.lineTo(40, 40); c.stroke(); });
      drawTile(2, c => { c.lineWidth = 16; c.beginPath(); c.moveTo(-30, -30); c.lineTo(30, 30); c.stroke(); });
      drawTile(3, c => { c.lineWidth = 8; c.beginPath(); c.moveTo(-20, -20); c.lineTo(20, 20); c.stroke(); });
      drawTile(4, c => { c.lineWidth = 4; c.beginPath(); c.moveTo(-10, -10); c.lineTo(10, 10); c.stroke(); });
      drawTile(5, c => { c.lineWidth = 2; c.beginPath(); c.moveTo(-5, -5); c.lineTo(5, 5); c.stroke(); });
      drawTile(6, c => { c.fillStyle = '#ffffff'; c.fillRect(-2, -2, 4, 4); });
    } else if (style === 'blocks') {
      drawTile(0, c => c.fillRect(-50, -50, 100, 100));
      drawTile(1, c => { c.fillRect(-50, -50, 100, 50); c.fillRect(-50, 0, 50, 50); }); 
      drawTile(2, c => { c.fillRect(-50, -50, 50, 50); c.fillRect(0, 0, 50, 50); }); // checker
      drawTile(3, c => { c.fillRect(-25, -50, 50, 100); }); // vertical bar
      drawTile(4, c => { c.fillRect(-50, -25, 100, 50); }); // horizontal bar
      drawTile(5, c => { c.fillRect(-25, -25, 50, 50); }); // small square
      drawTile(6, c => { c.fillRect(-10, -10, 20, 20); }); // tiny square
    } else if (style === 'crosshatch') {
      const line = (c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) => { c.beginPath(); c.moveTo(x1,y1); c.lineTo(x2,y2); c.stroke(); };
      drawTile(0, c => { c.lineWidth=8; for(let i=-60; i<=60; i+=20){ line(c, i, -60, i, 60); line(c, -60, i, 60, i); }});
      drawTile(1, c => { c.lineWidth=6; for(let i=-60; i<=60; i+=20){ line(c, i, -60, 60, -i); line(c, -60, i, -i, 60); }}); // X hatch
      drawTile(2, c => { c.lineWidth=6; for(let i=-60; i<=60; i+=20){ line(c, i, -60, i, 60); }}); // Vertical
      drawTile(3, c => { c.lineWidth=6; for(let i=-60; i<=60; i+=20){ line(c, -60, i, 60, i); }}); // Horizontal
      drawTile(4, c => { c.lineWidth=6; for(let i=-60; i<=60; i+=30){ line(c, i, -60, 60, -i); }}); // single diag direction density
      drawTile(5, c => { c.lineWidth=4; line(c, -50, -50, 50, 50); }); // one line
      drawTile(6, c => { c.lineWidth=4; line(c, -10, -10, 10, 10); }); // tiny dash
    } else if (style === 'cellular') {
      drawTile(0, c => { c.beginPath(); c.arc(0,0, 50, 0, Math.PI*2); c.fill(); });
      drawTile(1, c => { c.beginPath(); c.arc(0,0, 40, 0, Math.PI*2); c.fill(); c.globalCompositeOperation='destination-out'; c.beginPath(); c.arc(0,0, 20, 0, Math.PI*2); c.fill(); c.globalCompositeOperation='source-over'; }); // donut
      drawTile(2, c => { c.beginPath(); c.arc(-20, -20, 20, 0, Math.PI*2); c.arc(20, 20, 20, 0, Math.PI*2); c.fill(); }); // two cells
      drawTile(3, c => { c.beginPath(); c.arc(-20, 20, 15, 0, Math.PI*2); c.arc(20, -20, 15, 0, Math.PI*2); c.arc(0, 0, 15, 0, Math.PI*2); c.fill(); }); // three cells
      drawTile(4, c => { c.lineWidth = 10; c.beginPath(); c.arc(0,0, 30, 0, Math.PI*2); c.stroke(); }); // hollow
      drawTile(5, c => { c.beginPath(); c.arc(0,0, 15, 0, Math.PI*2); c.fill(); });
      drawTile(6, c => { c.beginPath(); c.arc(0,0, 5, 0, Math.PI*2); c.fill(); });
    } else if (style === 'halftone') {
      drawTile(0, c => { c.beginPath(); c.arc(0,0, 60, 0, Math.PI*2); c.fill(); }); 
      drawTile(1, c => { c.beginPath(); c.arc(0,0, 50, 0, Math.PI*2); c.fill(); });
      drawTile(2, c => { c.beginPath(); c.arc(0,0, 40, 0, Math.PI*2); c.fill(); });
      drawTile(3, c => { c.beginPath(); c.arc(0,0, 30, 0, Math.PI*2); c.fill(); });
      drawTile(4, c => { c.beginPath(); c.arc(0,0, 20, 0, Math.PI*2); c.fill(); });
      drawTile(5, c => { c.beginPath(); c.arc(0,0, 10, 0, Math.PI*2); c.fill(); });
      drawTile(6, c => { c.beginPath(); c.arc(0,0, 3, 0, Math.PI*2); c.fill(); });
    }
    
    this.atlasTexture.image = canvas;
    this.atlasTexture.needsUpdate = true;
  }
  
  private initGeometry() {
    // 1 base quad
    const position = new Float32Array([
      -0.5, -0.5,
       0.5, -0.5,
      -0.5,  0.5,
       0.5,  0.5,
    ]);
    const uv = new Float32Array([
      0, 0,
      1, 0,
      0, 1,
      1, 1,
    ]);
    const index = new Uint16Array([
      0, 1, 2,
      2, 1, 3
    ]);

    this.program = new Program(this.gl, {
      vertex: VERTEX_SHADER,
      fragment: FRAGMENT_SHADER,
      transparent: true,
      uniforms: {
        uSourceTexture: { value: this.sourceTexture },
        uAtlasTexture: { value: this.atlasTexture },
        uGridColsRows: { value: new Float32Array([this.gridCols, this.gridRows]) },
        uResolution: { value: new Float32Array([this.renderer.width, this.renderer.height]) },
        uInvert: { value: 0.0 },
        uColorA: { value: new Float32Array([0.0, 0.0, 0.0]) },
        uColorB: { value: new Float32Array([1.0, 1.0, 1.0]) },
        uMidtoneScale: { value: 0.5 },
        uBaseShapeScale: { value: 1.0 },
        uRotation: { value: 0.0 },
        uTime: { value: 0.0 },
      }
    });
    
    this.updateGridSize(this.gridCols, this.gridRows);
  }
  
  public updateGridSize(cols: number, rows: number) {
    this.gridCols = Math.floor(cols);
    this.gridRows = Math.floor(rows);
    
    const count = this.gridCols * this.gridRows;
    const instancePosition = new Float32Array(count * 3);
    
    let i = 0;
    for (let y = 0; y < this.gridRows; y++) {
      for (let x = 0; x < this.gridCols; x++) {
        instancePosition[i++] = x;
        // Flip y so 0,0 is bottom left in webgl, but let's map text correctly
        // source texture usually 0 is bottom. For video 0 is top. We can invert V in shader or here.
        // Let's invert y index here so grid draws top to bottom relative to video.
        instancePosition[i++] = (this.gridRows - 1) - y; 
        instancePosition[i++] = 1.0; // scale not used in attribute anymore
      }
    }
    
    // We recreate geometry when grid size changes
    const geometry = new Geometry(this.gl, {
      position: { size: 2, data: new Float32Array([-0.5,-0.5, 0.5,-0.5, -0.5,0.5, 0.5,0.5]) },
      uv: { size: 2, data: new Float32Array([0,0, 1,0, 0,1, 1,1]) },
      index: { data: new Uint16Array([0,1,2, 2,1,3]) },
      instancePosition: { instanced: 1, size: 3, data: instancePosition }
    });
    
    if (this.mesh) {
        this.mesh.geometry.remove();
        this.mesh.setParent(null);
    }
    
    this.mesh = new Mesh(this.gl, { geometry, program: this.program });
    this.mesh.setParent(this.scene);
    
    this.program.uniforms.uGridColsRows.value[0] = this.gridCols;
    this.program.uniforms.uGridColsRows.value[1] = this.gridRows;
  }
  
  hexToRgb(hex: string) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? [
      parseInt(result[1], 16) / 255,
      parseInt(result[2], 16) / 255,
      parseInt(result[3], 16) / 255
    ] : [0,0,0];
  }

  private currentShapeSet: 'geometric' | 'ascii' | 'minimal' | 'blocks' | 'crosshatch' | 'cellular' | 'halftone' = 'geometric';
  private currentAsciiChars: string = '@#S%?*.';

  updateConfig(config: DitherConfig) {
    if (this.currentShapeSet !== config.shapeSet || this.currentAsciiChars !== config.asciiChars) {
      this.currentShapeSet = config.shapeSet;
      this.currentAsciiChars = config.asciiChars;
      this.createAtlas(config.shapeSet, config.asciiChars);
    }

    this.program.uniforms.uInvert.value = config.invert ? 1.0 : 0.0;
    
    const rgbA = this.hexToRgb(config.colorA);
    const rgbB = this.hexToRgb(config.colorB);
    this.program.uniforms.uColorA.value[0] = rgbA[0];
    this.program.uniforms.uColorA.value[1] = rgbA[1];
    this.program.uniforms.uColorA.value[2] = rgbA[2];
    
    this.program.uniforms.uColorB.value[0] = rgbB[0];
    this.program.uniforms.uColorB.value[1] = rgbB[1];
    this.program.uniforms.uColorB.value[2] = rgbB[2];
    
    this.program.uniforms.uMidtoneScale.value = config.midtoneScale;
    this.program.uniforms.uBaseShapeScale.value = config.baseScale;
    this.program.uniforms.uRotation.value = config.rotation;
    
    // Auto adjust rows based on aspect ratio
    const currentCols = this.gridCols;
    // For 1:1 shape aspect ratio, we calculate rows
    const ratio = config.resolutionX / config.resolutionY;
    const targetRows = currentCols / ratio;
    
    if (Math.abs(targetRows - this.gridRows) > 1) {
        // Debounce or just update
        this.updateGridSize(currentCols, targetRows);
    }
  }

  resize(width: number, height: number) {
    this.renderer.setSize(width, height);
    this.program.uniforms.uResolution.value[0] = width;
    this.program.uniforms.uResolution.value[1] = height;
  }
  
  setSource(videoOrCanvas: HTMLVideoElement | HTMLCanvasElement) {
     if (videoOrCanvas instanceof HTMLVideoElement) {
       if (videoOrCanvas.videoWidth === 0) return;
     }
     this.sourceTexture.image = videoOrCanvas;
     this.sourceTexture.needsUpdate = true;
  }

  render(time: number) {
    this.program.uniforms.uTime.value = time * 0.001;
    this.renderer.render({ scene: this.scene, camera: this.camera });
  }
}
