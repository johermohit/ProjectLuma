export class GenerativeCanvas {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  time = 0;
  customText = "L U M A";
  subText = "DITHER SYNTH";

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 1024;
    this.ctx = this.canvas.getContext('2d')!;
  }

  update(dt: number) {
    this.time += dt * 0.001;
    const w = this.canvas.width;
    const h = this.canvas.height;
    
    // Clear
    this.ctx.fillStyle = '#050510';
    this.ctx.fillRect(0, 0, w, h);
    
    // Abstract geometric shapes background
    for(let i=0; i<5; i++) {
        const x = w/2 + Math.sin(this.time * 0.4 + i * 1.3) * w * 0.4;
        const y = h/2 + Math.cos(this.time * 0.3 + i * 2.1) * h * 0.4;
        const size = w * 0.2 + Math.sin(this.time * 1.5 + i) * w * 0.15;
        
        this.ctx.save();
        this.ctx.translate(x, y);
        this.ctx.rotate(this.time * (i % 2 === 0 ? 0.5 : -0.5));
        
        let color = '#ffffff';
        if (i===0) color = '#ff0055';
        if (i===1) color = '#00ffcc';
        if (i===2) color = '#5500ff';
        
        this.ctx.fillStyle = color;
        this.ctx.globalCompositeOperation = 'screen';
        
        if (i % 2 === 0) {
            this.ctx.fillRect(-size/2, -size/2, size, size);
        } else {
            this.ctx.beginPath();
            this.ctx.arc(0, 0, size/2, 0, Math.PI * 2);
            this.ctx.fill();
        }
        this.ctx.restore();
    }

    // Bold Typography
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.fillStyle = '#ffffff';
    this.ctx.font = '900 160px "Inter", sans-serif';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    
    this.ctx.save();
    this.ctx.translate(w/2, h/2);
    this.ctx.scale(1.0 + Math.sin(this.time * 2) * 0.05, 1.0 + Math.sin(this.time * 2) * 0.05);
    this.ctx.fillText(this.customText, 0, -60);
    this.ctx.font = '600 40px "JetBrains Mono", monospace';
    this.ctx.fillText(this.subText, 0, 60);
    this.ctx.restore();
    
    // Vignette
    const grad = this.ctx.createRadialGradient(w/2, h/2, w*0.2, w/2, h/2, w*0.8);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.8)');
    this.ctx.fillStyle = grad;
    this.ctx.fillRect(0, 0, w, h);
  }
}
