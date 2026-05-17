import React, { useState, useRef, useEffect } from 'react';
import { 
  UploadCloud, 
  Grid3X3, 
  Grid, 
  Settings as Focus, 
  MoveDiagonal, 
  Palette, 
  SunMedium, 
  FileText,
  Loader2,
  Image as ImageIcon,
  ChevronRight,
  Maximize,
  Download
} from 'lucide-react';

// 在「AI 设置」中填写 Key，会保存到浏览器 localStorage
const AI_PROVIDERS = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    hint: '免费额度：aistudio.google.com 申请 Key，推荐 gemini-2.0-flash',
    model: 'gemini-2.0-flash',
    storageKey: 'pha_api_gemini',
  },
  groq: {
    id: 'groq',
    name: 'Groq（Llama 4 Scout）',
    hint: '免费额度：console.groq.com，速度快、成本低',
    model: 'meta-llama/llama-4-scout-17b-16e-instruct',
    storageKey: 'pha_api_groq',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter（Qwen2.5-VL 免费）',
    hint: '免费模型：openrouter.ai 注册后使用 qwen2.5-vl-32b-instruct:free',
    model: 'qwen/qwen2.5-vl-32b-instruct:free',
    storageKey: 'pha_api_openrouter',
  },
};

const loadStored = (key, fallback = '') => {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
};

/** Groq base64 上限约 4MB，上传前按需压缩 */
const compressImageForApi = (dataUrl, maxBase64Bytes = 3_500_000) => {
  return new Promise((resolve) => {
    const base64 = dataUrl.split(',')[1] || '';
    if (base64.length <= maxBase64Bytes) {
      resolve({ base64, mimeType: dataUrl.match(/data:([^;]+)/)?.[1] || 'image/jpeg' });
      return;
    }
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let { width, height } = img;
      const ratio = Math.sqrt(maxBase64Bytes / base64.length);
      width = Math.max(320, Math.floor(width * ratio));
      height = Math.max(240, Math.floor(height * ratio));
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      const out = canvas.toDataURL('image/jpeg', 0.82);
      resolve({ base64: out.split(',')[1], mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ base64, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
};

const TOOLS = [
  { id: 'thirds', name: '三分法', category: '构图', icon: Grid3X3, promptLabel: '三分线构图' },
  { id: 'fourths', name: '四分线', category: '构图', icon: Grid, promptLabel: '四分线构图' },
  { id: 'golden', name: '黄金分割', category: '构图', icon: Focus, promptLabel: '黄金分割线' },
  { id: 'diagonals', name: '引导线/对角线', category: '构图', icon: MoveDiagonal, promptLabel: '对角线与引导线' },
  { id: 'color', name: '色彩和谐', category: '色彩', icon: Palette, promptLabel: '色彩关系与和谐度' },
  { id: 'exposure', name: '光影与曝光', category: '光影', icon: SunMedium, promptLabel: '光影层次与曝光直方图' },
  { id: 'report', name: '综合报告', category: '报告', icon: FileText, promptLabel: '综合评估报告' }
];

export default function App() {
  const [image, setImage] = useState(null);
  const [base64Data, setBase64Data] = useState(null);
  const [activeTool, setActiveTool] = useState('thirds');
  const [analysisMode, setAnalysisMode] = useState('thirds');
  const [loading, setLoading] = useState(false);
  const [analysisResults, setAnalysisResults] = useState({});
  const [error, setError] = useState(null);
  const [aiProvider, setAiProvider] = useState(() => loadStored('pha_ai_provider', 'gemini'));
  const [apiKeys, setApiKeys] = useState(() => ({
    gemini: loadStored(AI_PROVIDERS.gemini.storageKey),
    groq: loadStored(AI_PROVIDERS.groq.storageKey),
    openrouter: loadStored(AI_PROVIDERS.openrouter.storageKey),
  }));
  const [showAiSettings, setShowAiSettings] = useState(false);

  const fileInputRef = useRef(null);

  useEffect(() => {
    try { localStorage.setItem('pha_ai_provider', aiProvider); } catch {}
  }, [aiProvider]);

  const updateApiKey = (providerId, value) => {
    setApiKeys(prev => ({ ...prev, [providerId]: value }));
    try { localStorage.setItem(AI_PROVIDERS[providerId].storageKey, value); } catch {}
  };

  // Handle Image Upload
  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('请上传图片文件');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      const dataUrl = event.target.result;
      setImage(dataUrl);
      const { base64, mimeType } = await compressImageForApi(
        dataUrl,
        aiProvider === 'groq' ? 3_500_000 : 8_000_000
      );
      setBase64Data({ base64, mimeType });
      setAnalysisResults({});
      setError(null);
      analyzeImage(base64, 'thirds', mimeType);
    };
    reader.readAsDataURL(file);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);
      if (fileInputRef.current) {
        fileInputRef.current.files = dataTransfer.files;
        handleImageUpload({ target: fileInputRef.current });
      }
    }
  };

  const buildAnalysisPrompt = (toolInfo) => `你是一名专业的摄影构图老师和视觉分析师。请基于用户上传的照片和当前的分析维度：【${toolInfo.promptLabel}】，分析这张照片。

要求：
1. 先客观描述画面事实，不要先下审美结论（例如：主体位于什么位置，光线从哪里来，主要颜色是什么）。
2. 解释这些事实为什么会影响心理舒适感、秩序感或注意力流动。
3. 给出 0-100 的评分。
4. 给出 2-3 条具体、可执行的改进建议（如：向右裁切 10%，降低背景饱和度等）。
5. 提醒用户摄影规则不是绝对的，指出画面中是否有合理的“破例”。

请使用清晰的段落结构，语言通俗易懂。如果当前维度是【综合报告】，请输出一份全面的总结，包含构图、色彩、光影的分项点评和总体改进方案。`;

  const callVisionApi = async (providerId, apiKey, prompt, base64Img, mimeType) => {
    const provider = AI_PROVIDERS[providerId];
    if (!apiKey?.trim()) {
      throw new Error(`请先在「AI 设置」中填写 ${provider.name} 的 API Key`);
    }

    if (providerId === 'gemini') {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${provider.model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              role: 'user',
              parts: [
                { text: prompt },
                { inlineData: { mimeType, data: base64Img } },
              ],
            }],
          }),
        }
      );
      if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
      const data = await response.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text;
    }

    if (providerId === 'groq') {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: provider.model,
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Img}` } },
            ],
          }],
          max_completion_tokens: 2048,
        }),
      });
      if (!response.ok) throw new Error(`Groq HTTP ${response.status}`);
      const data = await response.json();
      return data.choices?.[0]?.message?.content;
    }

    if (providerId === 'openrouter') {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : '',
          'X-Title': 'Photo Harmony Analyzer',
        },
        body: JSON.stringify({
          model: provider.model,
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Img}` } },
            ],
          }],
          max_tokens: 2048,
        }),
      });
      if (!response.ok) throw new Error(`OpenRouter HTTP ${response.status}`);
      const data = await response.json();
      return data.choices?.[0]?.message?.content;
    }

    throw new Error('未知的 AI 提供商');
  };

  const analyzeImage = async (base64Img, toolId, mimeType = 'image/jpeg') => {
    if (!base64Img) return;

    const cacheKey = `${aiProvider}:${toolId}`;
    if (analysisResults[cacheKey]) {
      setAnalysisMode(toolId);
      setActiveTool(toolId);
      return;
    }

    setLoading(true);
    setError(null);
    setActiveTool(toolId);
    setAnalysisMode(toolId);

    const toolInfo = TOOLS.find(t => t.id === toolId);
    const prompt = buildAnalysisPrompt(toolInfo);
    const apiKey = apiKeys[aiProvider];

    try {
      const fetchWithRetry = async (retries = 3, delay = 1000) => {
        for (let i = 0; i < retries; i++) {
          try {
            return await callVisionApi(aiProvider, apiKey, prompt, base64Img, mimeType);
          } catch (e) {
            if (i === retries - 1) throw e;
            await new Promise(res => setTimeout(res, delay * Math.pow(2, i)));
          }
        }
      };

      const textResponse = await fetchWithRetry();

      if (textResponse) {
        setAnalysisResults(prev => ({
          ...prev,
          [cacheKey]: textResponse,
        }));
      } else {
        throw new Error('无法解析 AI 响应');
      }
    } catch (err) {
      console.error(err);
      setError(err.message || 'AI 分析失败，请检查网络、API Key 或切换其他模型。');
    } finally {
      setLoading(false);
    }
  };

  const getResultForTool = (toolId) => analysisResults[`${aiProvider}:${toolId}`];

  const handleToolClick = (toolId) => {
    setActiveTool(toolId);
    if (!getResultForTool(toolId) && base64Data) {
      analyzeImage(base64Data.base64, toolId, base64Data.mimeType);
    } else {
      setAnalysisMode(toolId);
    }
  };

  // Overlay Rendering Components
  const ThirdsOverlay = () => (
    <div className="absolute inset-0 pointer-events-none">
      {/* Horizontal Lines */}
      <div className="absolute w-full h-[1px] bg-white/70 top-1/3 shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
      <div className="absolute w-full h-[1px] bg-white/70 top-2/3 shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
      {/* Vertical Lines */}
      <div className="absolute h-full w-[1px] bg-white/70 left-1/3 shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
      <div className="absolute h-full w-[1px] bg-white/70 left-2/3 shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
      {/* Intersections (Power Points) */}
      {[ [1/3, 1/3], [2/3, 1/3], [1/3, 2/3], [2/3, 2/3] ].map(([left, top], i) => (
        <div key={i} className="absolute w-4 h-4 rounded-full border-2 border-red-500 bg-red-500/30" 
             style={{ left: `${left * 100}%`, top: `${top * 100}%`, transform: 'translate(-50%, -50%)' }} />
      ))}
    </div>
  );

  const FourthsOverlay = () => (
    <div className="absolute inset-0 pointer-events-none">
      {[1, 2, 3].map(i => (
        <React.Fragment key={`h-${i}`}>
          <div className="absolute w-full h-[1px] bg-white/50 shadow-[0_1px_2px_rgba(0,0,0,0.8)]" style={{ top: `${(i/4)*100}%` }} />
          <div className="absolute h-full w-[1px] bg-white/50 shadow-[0_1px_2px_rgba(0,0,0,0.8)]" style={{ left: `${(i/4)*100}%` }} />
        </React.Fragment>
      ))}
    </div>
  );

  const GoldenOverlay = () => (
    <div className="absolute inset-0 pointer-events-none">
      {/* Phi Lines approx 0.382 and 0.618 */}
      <div className="absolute w-full h-[1px] bg-yellow-400/80 top-[38.2%] shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
      <div className="absolute w-full h-[1px] bg-yellow-400/80 top-[61.8%] shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
      <div className="absolute h-full w-[1px] bg-yellow-400/80 left-[38.2%] shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
      <div className="absolute h-full w-[1px] bg-yellow-400/80 left-[61.8%] shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
      {[ [38.2, 38.2], [61.8, 38.2], [38.2, 61.8], [61.8, 61.8] ].map(([left, top], i) => (
        <div key={i} className="absolute w-3 h-3 rounded-full border-2 border-yellow-400 bg-yellow-400/30" 
             style={{ left: `${left}%`, top: `${top}%`, transform: 'translate(-50%, -50%)' }} />
      ))}
    </div>
  );

  const DiagonalsOverlay = () => (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
       <svg className="w-full h-full" preserveAspectRatio="none">
         <line x1="0" y1="0" x2="100%" y2="100%" stroke="rgba(255,255,255,0.7)" strokeWidth="2" style={{filter: 'drop-shadow(0px 1px 2px rgba(0,0,0,0.8))'}}/>
         <line x1="100%" y1="0" x2="0" y2="100%" stroke="rgba(255,255,255,0.7)" strokeWidth="2" style={{filter: 'drop-shadow(0px 1px 2px rgba(0,0,0,0.8))'}}/>
       </svg>
    </div>
  );

  // Utility to format markdown-like text to simple HTML elements for the MVP
  const formatAnalysisText = (text) => {
    if (!text) return null;
    return text.split('\n').map((line, index) => {
      if (line.startsWith('**') && line.endsWith('**')) {
        return <h3 key={index} className="text-lg font-bold mt-4 mb-2 text-zinc-100">{line.replace(/\*\*/g, '')}</h3>;
      }
      if (line.startsWith('* ')) {
        return <li key={index} className="ml-4 mb-1 text-zinc-300 list-disc">{line.substring(2)}</li>;
      }
      if (line.match(/^\d+\./)) {
        return <p key={index} className="mt-3 mb-1 font-semibold text-zinc-200">{line}</p>;
      }
      // Handle bold within text
      const parts = line.split(/(\*\*.*?\*\*)/g);
      const formattedLine = parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return <strong key={i} className="text-zinc-100">{part.slice(2, -2)}</strong>;
        }
        return part;
      });

      return line.trim() ? <p key={index} className="mb-2 text-zinc-300 leading-relaxed">{formattedLine}</p> : <br key={index} />;
    });
  };


  return (
    <div className="min-h-screen md:h-screen bg-zinc-950 text-zinc-200 font-sans flex flex-col md:overflow-hidden">
      {/* Header */}
      <header className="shrink-0 border-b border-zinc-800 bg-zinc-900/50 backdrop-blur-md sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center">
              <Focus className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-bold bg-gradient-to-r from-blue-400 to-teal-400 bg-clip-text text-transparent">
              Photo Harmony Analyzer
            </h1>
          </div>
          {image && (
            <button 
              onClick={() => {setImage(null); setBase64Data(null); setAnalysisResults({});}}
              className="text-sm text-zinc-400 hover:text-white transition-colors px-3 py-1.5 rounded-md hover:bg-zinc-800"
            >
              重新上传
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 min-h-0 max-w-7xl mx-auto w-full p-4 flex flex-col md:flex-row gap-6 overflow-y-auto md:overflow-hidden">
        
        {/* Left: Image Canvas */}
        <div className="flex-1 min-h-0 bg-zinc-900 rounded-2xl border border-zinc-800 overflow-hidden flex flex-col shadow-2xl relative">
          {!image ? (
            <div 
              className="flex-1 flex flex-col items-center justify-center p-8 border-2 border-dashed border-zinc-700 m-4 rounded-xl hover:bg-zinc-800/50 transition-colors cursor-pointer"
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="w-16 h-16 bg-zinc-800 rounded-full flex items-center justify-center mb-4">
                <UploadCloud className="w-8 h-8 text-blue-400" />
              </div>
              <h3 className="text-xl font-semibold mb-2 text-zinc-100">点击或拖拽上传照片</h3>
              <p className="text-zinc-500 text-sm mb-6 text-center max-w-md">
                支持 JPG, PNG, WebP 格式。<br/>
                您的图片将在本地处理，并安全传输至 AI 模型进行阅片分析。
              </p>
              <button className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg font-medium transition-colors">
                选择文件
              </button>
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleImageUpload} 
                accept="image/*" 
                className="hidden" 
              />
            </div>
          ) : (
            <div className="flex-1 min-h-0 relative flex items-center justify-center bg-black/40 overflow-hidden p-4">
              <div className="relative inline-block max-w-full max-h-full">
                <img 
                  src={image} 
                  alt="Uploaded preview" 
                  className="block max-w-full max-h-full object-contain rounded-sm shadow-2xl" 
                />
                
                {/* Dynamic Overlays */}
                {activeTool === 'thirds' && <ThirdsOverlay />}
                {activeTool === 'fourths' && <FourthsOverlay />}
                {activeTool === 'golden' && <GoldenOverlay />}
                {activeTool === 'diagonals' && <DiagonalsOverlay />}
                {activeTool === 'color' && (
                  <div className="absolute top-4 right-4 bg-black/60 backdrop-blur-md p-3 rounded-lg border border-white/10 text-xs flex flex-col gap-2 shadow-xl">
                    <div className="flex items-center gap-2"><Palette className="w-4 h-4 text-pink-400"/>色彩模式</div>
                    <p className="text-zinc-400 w-32">AI 正在分析主体色彩关系与色相和谐度...</p>
                  </div>
                )}
                {activeTool === 'exposure' && (
                  <div className="absolute bottom-4 left-4 right-4 h-1 bg-gradient-to-r from-blue-500 via-zinc-500 to-red-500 rounded-full opacity-70" />
                )}
              </div>
            </div>
          )}

          {/* Canvas Bottom Controls (Mock) */}
          {image && (
            <div className="h-12 border-t border-zinc-800 bg-zinc-900/80 px-4 flex items-center justify-between text-zinc-400 text-sm">
              <div className="flex items-center gap-4">
                <span>图层透明度</span>
                <input type="range" className="w-24 accent-blue-500" defaultValue="70" />
              </div>
              <button className="p-1.5 hover:bg-zinc-800 rounded-md transition-colors" title="全屏预览">
                <Maximize className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Tools & AI — 诊断区固定高度、内部滚动 */}
        <div className="w-full md:w-[400px] flex flex-col gap-4 min-h-0 md:h-full shrink-0 overflow-hidden">
          
          {/* Tools Palette */}
          <div className="bg-zinc-900 rounded-2xl border border-zinc-800 p-4 shadow-xl shrink-0">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-zinc-500 uppercase tracking-wider">分析维度</h2>
              <button
                type="button"
                onClick={() => setShowAiSettings(v => !v)}
                className="text-xs text-blue-400 hover:text-blue-300 transition-colors"
              >
                AI 设置
              </button>
            </div>
            {showAiSettings && (
              <div className="mb-3 p-3 rounded-xl bg-zinc-800/80 border border-zinc-700 space-y-3">
                <label className="block text-xs text-zinc-400">模型提供商</label>
                <select
                  value={aiProvider}
                  onChange={(e) => setAiProvider(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-zinc-200"
                >
                  {Object.values(AI_PROVIDERS).map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <p className="text-[11px] text-zinc-500 leading-snug">{AI_PROVIDERS[aiProvider].hint}</p>
                <label className="block text-xs text-zinc-400">API Key</label>
                <input
                  type="password"
                  value={apiKeys[aiProvider] || ''}
                  onChange={(e) => updateApiKey(aiProvider, e.target.value)}
                  placeholder="粘贴 API Key"
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-zinc-200"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              {TOOLS.map(tool => (
                <button
                  key={tool.id}
                  onClick={() => handleToolClick(tool.id)}
                  disabled={!image}
                  className={`flex items-center gap-2 p-2.5 rounded-xl transition-all duration-200 text-sm font-medium
                    ${!image ? 'opacity-50 cursor-not-allowed bg-zinc-800/50 text-zinc-600' : 
                      activeTool === tool.id 
                        ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/20' 
                        : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200'
                    }`}
                >
                  <tool.icon className={`w-4 h-4 ${activeTool === tool.id ? 'text-white' : 'text-zinc-500'}`} />
                  {tool.name}
                </button>
              ))}
            </div>
          </div>

          {/* AI 诊断面板：flex-1 + min-h-0，正文区 overflow-y-auto */}
          <div className="flex-1 min-h-[280px] max-h-[45vh] md:max-h-none md:min-h-0 bg-zinc-900 rounded-2xl border border-zinc-800 p-5 shadow-xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between mb-4 border-b border-zinc-800 pb-4 shrink-0">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></div>
                AI 审美诊断
              </h2>
              {image && TOOLS.find(t=>t.id === activeTool) && (
                <span className="text-xs bg-zinc-800 px-2 py-1 rounded-md text-zinc-400">
                  {TOOLS.find(t=>t.id === activeTool).name}
                </span>
              )}
            </div>

            <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar min-h-0">
              {!image ? (
                <div className="h-full flex flex-col items-center justify-center text-zinc-500 space-y-4">
                  <ImageIcon className="w-12 h-12 opacity-20" />
                  <p className="text-sm text-center">上传照片后<br/>AI 将在此提供专业构图解读</p>
                </div>
              ) : error ? (
                <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
                  {error}
                </div>
              ) : loading ? (
                <div className="h-full flex flex-col items-center justify-center space-y-4 text-zinc-400">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                  <p className="text-sm animate-pulse">正在使用 {AI_PROVIDERS[aiProvider].name} 解析画面...</p>
                </div>
              ) : getResultForTool(activeTool) ? (
                <div className="prose prose-invert prose-sm max-w-none">
                  {formatAnalysisText(getResultForTool(activeTool))}
                </div>
              ) : (
                <div className="text-zinc-500 text-sm text-center mt-10">
                  准备就绪，点击上方维度按钮开始分析
                </div>
              )}
            </div>

            {/* Action Bar */}
            {image && getResultForTool(activeTool) && !loading && (
              <div className="pt-4 mt-4 border-t border-zinc-800 flex justify-end shrink-0">
                 <button className="flex items-center gap-2 text-sm text-zinc-400 hover:text-white transition-colors bg-zinc-800 hover:bg-zinc-700 px-4 py-2 rounded-lg">
                   <Download className="w-4 h-4" />
                   保存分析报告
                 </button>
              </div>
            )}
          </div>
        </div>

      </main>

      {/* Global styles for scrollbar */}
      <style dangerouslySetInnerHTML={{__html: `
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.02);
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.1);
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.2);
        }
      `}} />
    </div>
  );
}