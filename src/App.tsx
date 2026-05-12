import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Layers, Monitor, Droplet, Sun, Maximize, RotateCcw, BoxSelect, UploadCloud, Download, Image as ImageIcon, Video as VideoIcon } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { DitherEngine, DitherConfig } from './lib/DitherEngine';
import { GenerativeCanvas } from './lib/GenerativeCanvas';
import { cn } from './lib/utils';

const PRESETS = [
  { name: 'Braille Surveillance', config: { colorA: '#000000', colorB: '#00ff44', shapeSet: 'ascii', baseScale: 1.0, midtoneScale: 0.1, invert: false, rotation: 0, asciiChars: '⣿⣷⣆⠤⠄  '} },
  { name: 'X-Ray Micrograph', config: { colorA: '#002233', colorB: '#88ffcc', shapeSet: 'halftone', baseScale: 1.8, midtoneScale: 0.5, invert: true, rotation: 0, asciiChars: '@#S%?*.'} },
  { name: 'Fabric of Reality', config: { colorA: '#2b1b11', colorB: '#f4decb', shapeSet: 'crosshatch', baseScale: 1.3, midtoneScale: 0.8, invert: false, rotation: 0.785, asciiChars: '@#S%?*.'} },
  { name: 'Biological Vector', config: { colorA: '#330022', colorB: '#ff00aa', shapeSet: 'cellular', baseScale: 1.1, midtoneScale: 1.0, invert: false, rotation: 0.4, asciiChars: '@#S%?*.'} },
  { name: 'Data Mosh', config: { colorA: '#220055', colorB: '#ffee00', shapeSet: 'blocks', baseScale: 1.0, midtoneScale: 0.0, invert: false, rotation: 0, asciiChars: '@#S%?*.'} },
  { name: 'Retina Burn', config: { colorA: '#ff0000', colorB: '#00ffff', shapeSet: 'halftone', baseScale: 1.5, midtoneScale: 0.8, invert: true, rotation: 0.1, asciiChars: '@#S%?*.'} },
  { name: 'Architectural Noise', config: { colorA: '#111111', colorB: '#cccccc', shapeSet: 'minimal', baseScale: 0.9, midtoneScale: 0.3, invert: false, rotation: 1.57, asciiChars: '@#S%?*.'} },
  { name: 'Punchcard System', config: { colorA: '#0033aa', colorB: '#ffffff', shapeSet: 'geometric', baseScale: 0.75, midtoneScale: 0.0, invert: false, rotation: 0, asciiChars: '@#S%?*.'} },
  { name: 'Liquid Monolith', config: { colorA: '#000000', colorB: '#ffffff', shapeSet: 'cellular', baseScale: 2.0, midtoneScale: 0.9, invert: true, rotation: 0, asciiChars: '@#S%?*.'} },
  { name: 'Tarot Weave', config: { colorA: '#1a0b2e', colorB: '#ffd700', shapeSet: 'crosshatch', baseScale: 1.2, midtoneScale: 0.4, invert: false, rotation: 0.25, asciiChars: '@#S%?*.'} },
  { name: 'Shattered CRT', config: { colorA: '#000022', colorB: '#ff88ff', shapeSet: 'ascii', baseScale: 1.1, midtoneScale: 0.2, invert: false, rotation: 0, asciiChars: 'MWX/\\- '} },
  { name: 'Ghost Printer', config: { colorA: '#ffffff', colorB: '#000000', shapeSet: 'halftone', baseScale: 0.8, midtoneScale: 0.5, invert: false, rotation: 0.2, asciiChars: '@#S%?*.'} },
  { name: 'Glitch Blocks', config: { colorA: '#050505', colorB: '#00ffc4', shapeSet: 'blocks', baseScale: 1.1, midtoneScale: 0.8, invert: false, rotation: 0, asciiChars: '@#S%?*.'} },
];

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<DitherEngine | null>(null);
  
  // Media refs
  const videoRef = useRef<HTMLVideoElement>(null);
  const uploadedVideoRef = useRef<HTMLVideoElement>(null);
  const uploadedImgRef = useRef<HTMLImageElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const genCanvasRef = useRef<GenerativeCanvas | null>(null);
  
  const [sourceType, setSourceType] = useState<'camera' | 'generative' | 'upload'>('generative');
  const [uploadType, setUploadType] = useState<'image' | 'video' | null>(null);
  const [videoError, setVideoError] = useState(false);
  
  // Settings
  const [config, setConfig] = useState<DitherConfig>({
    resolutionX: 1920,
    resolutionY: 1080,
    invert: false,
    colorA: '#09090b',
    colorB: '#f4f4f5',
    midtoneScale: 0.6,
    baseScale: 1.0,
    rotation: 0.0,
    shapeSet: 'geometric',
    asciiChars: '@#S%?*.',
  });
  
  const [gridDensity, setGridDensity] = useState(80); // maps to roughly columns
  const [generativeText, setGenerativeText] = useState("L U M A");
  const [generativeSubText, setGenerativeSubText] = useState("DITHER SYNTH");
  
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (genCanvasRef.current) {
      genCanvasRef.current.customText = generativeText;
      genCanvasRef.current.subText = generativeSubText;
    }
  }, [generativeText, generativeSubText]);

  useEffect(() => {
    if (!canvasRef.current || !containerRef.current) return;
    
    // Init Engine
    const engine = new DitherEngine(canvasRef.current);
    engineRef.current = engine;
    
    // Generative fallback
    genCanvasRef.current = new GenerativeCanvas();
    
    // Resize loop
    const resizeObserver = new ResizeObserver(entries => {
      for (let entry of entries) {
         const { width, height } = entry.contentRect;
         canvasRef.current!.width = width;
         canvasRef.current!.height = height;
         engine.resize(width, height);
         engine.updateConfig({ ...config, resolutionX: width, resolutionY: height });
      }
    });
    resizeObserver.observe(containerRef.current);

    // Render loop
    let reqId: number;
    let lastTime = 0;
    const render = (time: number) => {
      const dt = time - lastTime;
      lastTime = time;
      
      if (sourceType === 'generative' && genCanvasRef.current) {
        genCanvasRef.current.update(dt);
        engine.setSource(genCanvasRef.current.canvas);
      } else if (sourceType === 'camera' && videoRef.current && videoRef.current.readyState >= 2) {
        engine.setSource(videoRef.current);
      } else if (sourceType === 'upload') {
        if (uploadType === 'image' && uploadedImgRef.current && uploadedImgRef.current.complete) {
          engine.setSource(uploadedImgRef.current as any); // engine handles canvas/video, image is similar in webgl texImage2D
        } else if (uploadType === 'video' && uploadedVideoRef.current && uploadedVideoRef.current.readyState >= 2) {
          engine.setSource(uploadedVideoRef.current);
        }
      }
      
      engine.render(time);
      reqId = requestAnimationFrame(render);
    };
    reqId = requestAnimationFrame(render);
    
    return () => {
      cancelAnimationFrame(reqId);
      resizeObserver.disconnect();
    };
  }, [sourceType, uploadType]);

  // Handle file uploads
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSourceType('upload');
    const url = URL.createObjectURL(file);

    if (file.type.startsWith('image/')) {
      setUploadType('image');
      if (uploadedImgRef.current) {
        uploadedImgRef.current.src = url;
      }
    } else if (file.type.startsWith('video/')) {
      setUploadType('video');
      if (uploadedVideoRef.current) {
        uploadedVideoRef.current.src = url;
        uploadedVideoRef.current.play().catch(console.error);
      }
    }
  };

  const handleExport = () => {
    if (!canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `luma-export-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleRecordStart = () => {
    if (!canvasRef.current) return;
    try {
      const stream = canvasRef.current.captureStream(60);
      let options = { mimeType: 'video/webm;codecs=vp9' };
      if (!MediaRecorder.isTypeSupported(options.mimeType)) {
        options = { mimeType: 'video/webm;codecs=vp8' };
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
          options = { mimeType: 'video/webm' };
        }
      }
      
      const recorder = new MediaRecorder(stream, options);
      mediaRecorderRef.current = recorder;
      recordedChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: options.mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `luma-record-${Date.now()}.webm`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };

      recorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Error starting recording:", err);
    }
  };

  const handleRecordStop = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  // Handle config updates
  useEffect(() => {
    if (engineRef.current && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const updatedConfig = { ...config, resolutionX: rect.width, resolutionY: rect.height };
      engineRef.current.updateConfig(updatedConfig);
      
      // density max is ~300.
      engineRef.current.updateGridSize(gridDensity, gridDensity / (rect.width/rect.height));
    }
  }, [config, gridDensity]);

  // Camera setup
  useEffect(() => {
    if (sourceType === 'camera') {
      setVideoError(false);
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } })
        .then(stream => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
        })
        .catch(err => {
          console.error("Camera error:", err);
          setVideoError(true);
          setSourceType('generative');
        });
    } else {
       if (videoRef.current && videoRef.current.srcObject) {
         const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
         tracks.forEach(track => track.stop());
         videoRef.current.srcObject = null;
       }
    }
  }, [sourceType]);

  const updateAttr = (key: keyof DitherConfig, value: any) => {
    setConfig(prev => ({ ...prev, [key]: value }));
  };

  const SidebarButton = ({ active, onClick, icon: Icon, label }: any) => (
    <button 
      onClick={onClick}
      className={cn("p-3 rounded-lg flex flex-col items-center gap-2 transition-all duration-300", 
        active ? "bg-white text-black" : "bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800"
      )}
    >
      <Icon size={20} />
      <span className="text-[10px] uppercase tracking-wider font-semibold">{label}</span>
    </button>
  );

  return (
    <div className="flex h-screen w-full bg-black text-zinc-100 font-sans overflow-hidden selection:bg-zinc-800">
      <video ref={videoRef} playsInline muted className="hidden" />
      <video ref={uploadedVideoRef} playsInline muted loop className="hidden" />
      <img ref={uploadedImgRef} className="hidden" alt="upload hidden" />
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileUpload} 
        className="hidden" 
        accept="image/*,video/*"
      />
      
      {/* Canvas Layer */}
      <div className="flex-1 relative" ref={containerRef}>
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block cursor-crosshair" />
        
        {/* Top bar */}
        <div className="absolute top-4 left-4 right-4 flex justify-between items-center z-10 pointer-events-none">
          <div className="flex flex-col gap-1 items-start bg-black/40 backdrop-blur-md pl-4 pr-6 py-3 rounded-2xl border border-white/10 pointer-events-auto">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-white" />
              <h1 className="tracking-widest uppercase font-semibold text-sm">Luma</h1>
            </div>
            <p className="text-[10px] text-zinc-400 font-mono tracking-tighter uppercase pl-7">Aesthetic Dither Tool</p>
          </div>
          
          <div className="flex gap-2 pointer-events-auto bg-black/40 backdrop-blur-md p-1.5 rounded-full border border-white/10">
             <button
                onClick={() => setSourceType('generative')}
                className={cn("px-4 py-2 rounded-full transition-all flex items-center gap-2 text-xs font-medium", sourceType === 'generative' ? "bg-white text-black" : "hover:bg-white/20 text-zinc-300")}
             >
                <Monitor size={14}/> Demo
             </button>
             <button
                onClick={() => setSourceType('camera')}
                className={cn("px-4 py-2 rounded-full transition-all flex items-center gap-2 text-xs font-medium", sourceType === 'camera' ? "bg-white text-black" : "hover:bg-white/20 text-zinc-300")}
             >
                <Camera size={14}/> Camera
             </button>
             <button
                onClick={() => fileInputRef.current?.click()}
                className={cn("px-4 py-2 rounded-full transition-all flex items-center gap-2 text-xs font-medium", sourceType === 'upload' ? "bg-white text-black" : "hover:bg-white/20 text-zinc-300")}
             >
                <UploadCloud size={14}/> Upload
             </button>
             
             <div className="w-[1px] h-6 bg-white/20 mx-2 self-center"></div>
             
             {isRecording ? (
               <button
                  onClick={handleRecordStop}
                  className="px-4 py-2 rounded-full animate-pulse bg-red-600 hover:bg-red-500 text-white transition-all flex items-center gap-2 text-xs font-medium"
               >
                  <Monitor size={14}/> Stop REC
               </button>
             ) : (
               <button
                  onClick={handleRecordStart}
                  className="px-4 py-2 rounded-full bg-zinc-800 hover:bg-zinc-700 text-white transition-all flex items-center gap-2 text-xs font-medium border border-zinc-700"
               >
                  <VideoIcon size={14}/> Record
               </button>
             )}
             
             <button
                onClick={handleExport}
                className="px-4 py-2 rounded-full bg-blue-600 hover:bg-blue-500 text-white transition-all flex items-center gap-2 text-xs font-medium"
             >
                <ImageIcon size={14}/> Photo
             </button>
          </div>
        </div>
        
        {videoError && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-red-500/20 text-red-200 border border-red-500/50 px-4 py-2 rounded-full text-sm backdrop-blur-md">
            Camera access denied or unavailable.
          </div>
        )}
      </div>

      {/* Control Panel Layer */}
      <div className="w-80 bg-zinc-950 border-l border-zinc-800 flex flex-col z-20 shadow-2xl relative">
          <div className="p-6 pb-4 border-b border-zinc-800/50">
             <h2 className="text-xl font-light tracking-tight flex items-center gap-2">
               Control Panel
             </h2>
             <p className="text-zinc-500 text-xs mt-1">Design your structural dither matrix</p>
          </div>
          
          <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-8 custom-scrollbar">
            
            {sourceType === 'generative' && (
              <div className="space-y-4">
                <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold">Poster Text</label>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={generativeText}
                    onChange={e => setGenerativeText(e.target.value)}
                    placeholder="Main Header"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-zinc-500"
                  />
                  <input
                    type="text"
                    value={generativeSubText}
                    onChange={e => setGenerativeSubText(e.target.value)}
                    placeholder="Subtext"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-zinc-500"
                  />
                </div>
                <hr className="border-t border-zinc-800/50" />
              </div>
            )}

            {/* Presets */}
            <div className="space-y-3">
              <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold">Presets</label>
              <div className="grid grid-cols-2 gap-2">
                {PRESETS.map(preset => (
                  <button 
                    key={preset.name}
                    onClick={() => setConfig(prev => ({...prev, ...preset.config as any}))}
                    className="py-2 px-3 text-left rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-600 hover:bg-zinc-800 transition-all text-xs text-zinc-300 font-medium"
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            <hr className="border-t border-zinc-800/50" />

            {/* Shape Set Selection */}
            <div className="space-y-4">
              <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold flex items-center gap-2">
                <Layers size={14} /> Matrix Style
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['geometric', 'ascii', 'minimal', 'blocks', 'crosshatch', 'cellular', 'halftone'] as const).map(style => (
                  <button 
                    key={style}
                    onClick={() => updateAttr('shapeSet', style)}
                    className={cn(
                      "py-2 px-1 text-center rounded-lg text-[10px] uppercase font-bold tracking-wider border transition-all",
                      config.shapeSet === style 
                        ? "bg-white text-black border-white shadow-sm" 
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white"
                    )}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>

            {config.shapeSet === 'ascii' && (
              <div className="space-y-4">
                <div className="flex justify-between w-full">
                  <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold flex items-center gap-2">
                    ASCII Ramp (7 chars)
                  </label>
                </div>
                <input 
                  type="text" 
                  maxLength={7}
                  value={config.asciiChars} 
                  onChange={e => updateAttr('asciiChars', e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono tracking-[0.5em] text-white focus:outline-none focus:border-zinc-500"
                />
              </div>
            )}
            
            {/* Resolution */}
            <div className="space-y-4">
              <div className="flex justify-between w-full">
                <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold flex items-center gap-2">
                  <BoxSelect size={14} /> Density
                </label>
                <span className="text-xs font-mono text-zinc-500">{gridDensity}</span>
              </div>
              <input 
                type="range" min="20" max="300" step="1" 
                value={gridDensity} onChange={e => setGridDensity(Number(e.target.value))}
                className="w-full accent-white appearance-none h-1 bg-zinc-800 rounded-full outline-hidden"
              />
            </div>

            {/* Scale */}
            <div className="space-y-4">
              <div className="flex justify-between w-full">
                <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold flex items-center gap-2">
                  <Maximize size={14} /> Base Scale
                </label>
                <span className="text-xs font-mono text-zinc-500">{config.baseScale.toFixed(2)}x</span>
              </div>
              <input 
                type="range" min="0.1" max="3.0" step="0.05" 
                value={config.baseScale} onChange={e => updateAttr('baseScale', Number(e.target.value))}
                className="w-full accent-white appearance-none h-1 bg-zinc-800 rounded-full outline-hidden"
              />
            </div>
            
            {/* Midtone Dynamic Scale */}
            <div className="space-y-4">
              <div className="flex justify-between w-full">
                <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold flex items-center gap-2">
                  <Droplet size={14} /> Fluidity (Midtone)
                </label>
                <span className="text-xs font-mono text-zinc-500">{config.midtoneScale.toFixed(2)}</span>
              </div>
              <input 
                type="range" min="0.0" max="1.0" step="0.01" 
                value={config.midtoneScale} onChange={e => updateAttr('midtoneScale', Number(e.target.value))}
                className="w-full accent-white appearance-none h-1 bg-zinc-800 rounded-full outline-hidden"
              />
              <p className="text-[10px] text-zinc-600 leading-snug">
                Smoothly scales down shapes that land 'between' brightness tiers to create an organic flow.
              </p>
            </div>
            
            {/* Rotation */}
            <div className="space-y-4">
              <div className="flex justify-between w-full">
                <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold flex items-center gap-2">
                  <RotateCcw size={14} /> Rotation
                </label>
                <span className="text-xs font-mono text-zinc-500">{(config.rotation * (180/Math.PI)).toFixed(0)}°</span>
              </div>
              <input 
                type="range" min="0" max={Math.PI * 2} step="0.01" 
                value={config.rotation} onChange={e => updateAttr('rotation', Number(e.target.value))}
                className="w-full accent-white appearance-none h-1 bg-zinc-800 rounded-full outline-hidden"
              />
            </div>
            
            <hr className="border-t border-zinc-800/50" />
            
            {/* Colors */}
            <div className="space-y-4">
              <label className="text-xs uppercase tracking-widest text-zinc-400 font-semibold flex items-center gap-2">
                <Sun size={14} /> Color Map
              </label>
              
              <div className="flex items-center gap-4">
                 <div className="flex-1 flex flex-col gap-2">
                    <span className="text-[10px] text-zinc-500 uppercase">Shadow</span>
                    <label className="cursor-pointer relative overflow-hidden rounded-lg border border-zinc-800 group h-12 block">
                      <input 
                        type="color" 
                        value={config.colorA} 
                        onChange={e => updateAttr('colorA', e.target.value)} 
                        className="absolute inset-[-10px] w-[150%] h-[150%] opacity-0 cursor-pointer pointer-events-auto"
                      />
                      <div className="absolute inset-0 transition-all pointer-events-none" style={{ backgroundColor: config.colorA }}></div>
                      <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none bg-black/40 backdrop-blur-xs">
                          <span className="text-xs text-white font-mono">{config.colorA}</span>
                      </div>
                    </label>
                 </div>
                 
                 <div className="flex-1 flex flex-col gap-2">
                    <span className="text-[10px] text-zinc-500 uppercase">Highlight</span>
                    <label className="cursor-pointer relative overflow-hidden rounded-lg border border-zinc-800 group h-12 block">
                      <input 
                        type="color" 
                        value={config.colorB} 
                        onChange={e => updateAttr('colorB', e.target.value)} 
                        className="absolute inset-[-10px] w-[150%] h-[150%] opacity-0 cursor-pointer pointer-events-auto"
                      />
                      <div className="absolute inset-0 transition-all pointer-events-none" style={{ backgroundColor: config.colorB }}></div>
                      <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none bg-black/40 backdrop-blur-xs">
                          <span className="text-xs text-white font-mono">{config.colorB}</span>
                      </div>
                    </label>
                 </div>
              </div>
            </div>
            
            {/* Invert */}
            <div>
               <button 
                  onClick={() => updateAttr('invert', !config.invert)}
                  className={cn("w-full py-3 rounded-lg text-sm transition-all border font-medium flex items-center justify-center gap-2",
                    config.invert 
                      ? "bg-white text-black border-white" 
                      : "bg-transparent text-white border-zinc-700 hover:border-zinc-500"
                  )}
               >
                  <RefreshCw size={16} className={config.invert ? "animate-spin-slow" : ""} />
                  {config.invert ? "Logic Inverted" : "Invert Logic"}
               </button>
            </div>
            
          </div>
      </div>
    </div>
  );
}

