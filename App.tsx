import React, { useState, useRef, useEffect } from 'react';
import ImageUploader from './components/ImageUploader';
import PresetButtons from './components/PresetButtons';
import GeneratedDisplay from './components/GeneratedDisplay';
import PresetConfigModal from './components/PresetConfigModal';
import MagicBrushTool, { MagicBrushHandle } from './components/MagicBrushTool';
import FilterGrid, { FilterOption } from './components/FilterGrid';
import OutputSettingsPanel from './components/OutputSettingsPanel';
import WorkflowEditor from './components/WorkflowEditor';
import { UploadedImage, EditorMode, PresetPrompt, OutputSettings } from './types';
import { generateEditedImage, describeImageStyle, analyzeBackgroundContent, checkApiKeyValidity } from './services/geminiService';

// --- SYSTEM PROMPTS ---
const IDENTITY_GUARD = `
CRITICAL IDENTITY PRESERVATION PROTOCOL:
1. FACE LOCK: The face in the output image MUST be a 100% match to the Subject Image provided.
2. FEATURE ACCURACY: Do NOT alter the eye shape, nose structure, mouth shape, or jawline.
3. RECOGNIZABILITY: The person must be immediately recognizable as the exact same person from the input.
`;

const GEN_STYLES = ["Realistic", "Photorealistic", "Hyperrealistic", "Cinematic realism", "Anime 2D", "Ghibli", "Pixar", "Digital painting", "Watercolor", "Oil painting", "Pencil sketch", "Cyberpunk", "Surrealism"];
const GEN_ANGLES = ["Eye-level shot", "Low angle", "High angle", "Bird’s-eye view", "Close-up", "Full body shot", "Wide shot"];
const GEN_SUBJECTS = ["Human", "Man", "Woman", "Child", "Warrior", "Model", "Robot", "Animal", "Car", "Landscape"];
const GEN_ACTIONS = ["Standing still", "Walking", "Running", "Sitting", "Smiling", "Looking away", "Floating", "Dancing"];
const GEN_TONES = ["Warm tone", "Cool tone", "Neutral tone", "Vintage tone", "Neon bright"];
const GEN_MOODS = ["Happy", "Calm", "Mysterious", "Epic", "Dramatic", "Dreamy"];
const GEN_LIGHTING = ["Natural soft light", "Golden hour", "Studio softbox", "Rembrandt lighting", "Neon lighting", "Volumetric light"];

const App: React.FC = () => {
  const [apiKey, setApiKey] = useState('');
  const [isKeyVerified, setIsKeyVerified] = useState(false); 
  const [keyStatus, setKeyStatus] = useState<'idle' | 'validating' | 'valid' | 'invalid'>('idle');
  const [activeTab, setActiveTab] = useState<'generate' | 'standard' | 'magic_bg' | 'magic_brush' | 'magic_concept' | 'dark_room' | 'upscale' | 'workflow'>('generate');
  const [outputSettings, setOutputSettings] = useState<OutputSettings>({ model: 'flash', ratio: 'original', resolution: '1K' });
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [bgImages, setBgImages] = useState<UploadedImage[]>([]);
  const [brushImages, setBrushImages] = useState<UploadedImage[]>([]);
  const magicBrushRef = useRef<MagicBrushHandle>(null);
  const [conceptFaceImages, setConceptFaceImages] = useState<UploadedImage[]>([]);
  const [conceptStyleImages, setConceptStyleImages] = useState<UploadedImage[]>([]);
  const [darkRoomImages, setDarkRoomImages] = useState<UploadedImage[]>([]);
  const [styleRefImages, setStyleRefImages] = useState<UploadedImage[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<FilterOption | null>(null);
  const [darkRoomMode, setDarkRoomMode] = useState<'filter' | 'match'>('filter');
  const [upscaleImages, setUpscaleImages] = useState<UploadedImage[]>([]);
  const [upscaleRes, setUpscaleRes] = useState<'2K' | '4K'>('2K');
  const [prompt, setPrompt] = useState('');
  const [generatedImage, setGeneratedImage] = useState<string | null>(null);
  const [mode, setMode] = useState<EditorMode>(EditorMode.IDLE);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState<string>('Đang xử lý...');
  const [selectedPreset, setSelectedPreset] = useState<PresetPrompt | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  useEffect(() => {
    const checkKey = async () => {
      const storedKey = localStorage.getItem('user_gemini_key');
      if (storedKey) { setApiKey(storedKey); setIsKeyVerified(true); return; }
      if (process.env.API_KEY) { setApiKey(process.env.API_KEY); setIsKeyVerified(true); return; }
      if ((window as any).aistudio) {
        const hasKey = await (window as any).aistudio.hasSelectedApiKey();
        if (hasKey) setIsKeyVerified(true);
      }
    };
    checkKey();
  }, []);

  useEffect(() => {
    if (apiKey && apiKey.length > 10) localStorage.setItem('user_gemini_key', apiKey);
    const timeoutId = setTimeout(async () => {
      if (!apiKey || apiKey.length < 20) { setKeyStatus('idle'); return; }
      setKeyStatus('validating');
      const isValid = await checkApiKeyValidity(apiKey);
      setKeyStatus(isValid ? 'valid' : 'invalid');
      if (isValid && !isKeyVerified) setIsKeyVerified(true);
    }, 500);
    return () => clearTimeout(timeoutId);
  }, [apiKey]);

  const getParamFromPrompt = (key: string): string => {
    const regex = new RegExp(`\\[${key}:\\s*(.*?)\\]`, 'i');
    const match = prompt.match(regex);
    return match ? match[1] : '';
  };

  const setParamInPrompt = (key: string, value: string) => {
    let newPrompt = prompt;
    const regex = new RegExp(`\\[${key}:\\s*.*?\\]`, 'i');
    if (value) {
      const tag = `[${key}: ${value}]`;
      if (regex.test(newPrompt)) newPrompt = newPrompt.replace(regex, tag);
      else newPrompt = `${tag} ${newPrompt}`;
    } else {
      newPrompt = newPrompt.replace(regex, '').replace(/\s{2,}/g, ' ').trim();
    }
    setPrompt(newPrompt);
  };

  useEffect(() => {
    if (activeTab === 'generate' && !prompt.trim()) {
      setPrompt(`[Style: ] [Angle: ] [Subject: ] [Action: ] [Tone: ] [Mood: ] [Lighting: ] \n\n(Mô tả chi tiết của bạn ở đây...)`);
    }
  }, [activeTab]);

  const handleLinkGeminiKey = async () => {
    if ((window as any).aistudio) {
      try {
        const success = await (window as any).aistudio.openSelectKey();
        if (success) { if (process.env.API_KEY) setApiKey(process.env.API_KEY); setIsKeyVerified(true); }
      } catch (e) { console.error(e); }
    } else alert("Chỉ khả dụng trong Google AI Studio.");
  };

  const handleManualKeySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (keyStatus === 'valid') setIsKeyVerified(true);
    else alert("API Key không hợp lệ.");
  };

  const handleLogout = () => {
    localStorage.removeItem('user_gemini_key');
    setIsKeyVerified(false); setApiKey(''); setKeyStatus('idle'); setGeneratedImage(null); setMode(EditorMode.IDLE);
  };

  const getEffectiveKey = () => apiKey || process.env.API_KEY || '';

  const handleGenerate = async (customPrompt?: string) => {
    const finalPrompt = customPrompt || prompt;
    const currentKey = getEffectiveKey();
    if (!currentKey.trim()) { setErrorMsg("Vui lòng nhập API Key."); setMode(EditorMode.ERROR); return; }
    const isTextToImage = activeTab === 'generate';
    if (!isTextToImage && images.length === 0) { setErrorMsg("Vui lòng tải lên ảnh."); setMode(EditorMode.ERROR); return; }
    setMode(EditorMode.PROCESSING);
    setLoadingText(`Đang xử lý với ${outputSettings.model === 'pro' ? 'PRO' : 'Nano Banana'}...`);
    setErrorMsg(null);
    try {
      const strictPrompt = isTextToImage 
        ? `TASK: Text-to-Image Generation.\nUSER PROMPT: ${finalPrompt}` 
        : `${IDENTITY_GUARD}\nTASK: Image Editing\nINSTRUCTION: ${finalPrompt}`;
      const resultUrl = await generateEditedImage(currentKey, images, strictPrompt, outputSettings);
      setGeneratedImage(resultUrl); setMode(EditorMode.SUCCESS);
    } catch (err: any) { console.error(err); setErrorMsg(err.message); setMode(EditorMode.ERROR); }
  };

  const handleMagicMerge = async () => {
    const currentKey = getEffectiveKey();
    if (images.length === 0 || bgImages.length === 0) { setErrorMsg("Thiếu ảnh."); setMode(EditorMode.ERROR); return; }
    setMode(EditorMode.PROCESSING);
    try {
      setLoadingText("Đang phân tích ảnh nền...");
      const bgDescription = await analyzeBackgroundContent(currentKey, bgImages[0]);
      setLoadingText("Đang ghép chủ thể...");
      const mergePrompt = `${IDENTITY_GUARD}\nTASK: Composite.\nENVIRONMENT: "${bgDescription}"\nINSTRUCTIONS: ${prompt.trim()}`;
      const pass1 = await generateEditedImage(currentKey, images, mergePrompt, outputSettings);
      setLoadingText("Đang hòa trộn ánh sáng...");
      const final = await generateEditedImage(currentKey, [{ file: new File([], 'p1.png'), previewUrl: pass1, base64: pass1.split(',')[1], mimeType: 'image/png' }], "Refine lighting and shadows.", outputSettings);
      setGeneratedImage(final); setMode(EditorMode.SUCCESS);
    } catch (err: any) { setErrorMsg(err.message); setMode(EditorMode.ERROR); }
  };

  const handleMagicBrushEdit = async () => {
    const currentKey = getEffectiveKey();
    if (brushImages.length === 0 || !prompt.trim()) return;
    setMode(EditorMode.PROCESSING);
    try {
      const mask = await magicBrushRef.current?.getMask();
      if (!mask) throw new Error("Vui lòng bôi vùng cần sửa.");
      const res = await generateEditedImage(currentKey, [brushImages[0], { file: new File([], 'm.png'), previewUrl: '', base64: mask, mimeType: 'image/png' }], `Edit masked area: ${prompt}`, outputSettings);
      setGeneratedImage(res); setMode(EditorMode.SUCCESS);
    } catch (err: any) { setErrorMsg(err.message); setMode(EditorMode.ERROR); }
  };

  const handleMagicConceptSwap = async () => {
    const currentKey = getEffectiveKey();
    if (conceptFaceImages.length === 0 || conceptStyleImages.length === 0) return;
    setMode(EditorMode.PROCESSING);
    try {
      setLoadingText("Đang phân tích phong cách...");
      const style = await describeImageStyle(currentKey, conceptStyleImages[0]);
      const res = await generateEditedImage(currentKey, conceptFaceImages, `${IDENTITY_GUARD}\nSTYLE: ${style}\nEXTRA: ${prompt}`, outputSettings);
      setGeneratedImage(res); setMode(EditorMode.SUCCESS);
    } catch (err: any) { setErrorMsg(err.message); setMode(EditorMode.ERROR); }
  };

  const handleDarkRoomGen = async () => {
    const currentKey = getEffectiveKey();
    if (darkRoomImages.length === 0) return;
    setMode(EditorMode.PROCESSING);
    try {
      let fPrompt = darkRoomMode === 'filter' ? `Grade: ${selectedFilter?.prompt}` : "Match style from reference image.";
      const res = await generateEditedImage(currentKey, darkRoomMode === 'match' ? [...darkRoomImages, ...styleRefImages] : darkRoomImages, fPrompt, outputSettings);
      setGeneratedImage(res); setMode(EditorMode.SUCCESS);
    } catch (err: any) { setErrorMsg(err.message); setMode(EditorMode.ERROR); }
  };

  const handleUpscale = async () => {
    const currentKey = getEffectiveKey();
    if (upscaleImages.length === 0) return;
    setMode(EditorMode.PROCESSING);
    try {
      const res = await generateEditedImage(currentKey, upscaleImages, `Upscale to ${upscaleRes}.`, { model: 'pro', ratio: 'original', resolution: upscaleRes });
      setGeneratedImage(res); setMode(EditorMode.SUCCESS);
    } catch (err: any) { setErrorMsg(err.message); setMode(EditorMode.ERROR); }
  };

  const handleReset = () => {
    setImages([]); setBgImages([]); setBrushImages([]); setConceptFaceImages([]); setConceptStyleImages([]);
    setDarkRoomImages([]); setStyleRefImages([]); setUpscaleImages([]); setPrompt(''); setGeneratedImage(null); setMode(EditorMode.IDLE);
  };

  const GuideModal = () => (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl animate-fade-in">
        <div className="p-6 border-b border-slate-800 flex justify-between items-center bg-slate-800/50">
          <h2 className="text-xl font-bold text-orange-500">📖 Hướng Dẫn Sử Dụng IMAGE MAGIC EDITOR</h2>
          <button onClick={() => setIsGuideOpen(false)} className="text-slate-400 hover:text-white p-2">✕</button>
        </div>
        <div className="p-6 overflow-y-auto custom-scrollbar space-y-8 text-sm leading-relaxed">
          <section>
            <h3 className="text-lg font-bold text-white mb-2">🎨 1. TẠO ẢNH (Text-to-Image)</h3>
            <p className="text-slate-300">Dùng để tạo hình ảnh mới hoàn toàn từ văn bản. Bạn có thể chọn các dropdown để tự động điền thẻ (tags) vào khung prompt. Định dạng `[Style: ...]` giúp AI hiểu chính xác các thông số kỹ thuật.</p>
          </section>
          <section>
            <h3 className="text-lg font-bold text-white mb-2">🛠️ 2. CƠ BẢN (Image Editing)</h3>
            <p className="text-slate-300">Tải lên tối đa 4 ảnh. Sử dụng các nút <b>Preset (Công cụ nhanh)</b> để thực hiện các tác vụ phổ biến như Phục hồi ảnh cũ, Xóa nền, Thay đồ, hoặc Làm đẹp AI. Bạn cũng có thể tự nhập prompt tùy chỉnh.</p>
          </section>
          <section>
            <h3 className="text-lg font-bold text-white mb-2">✨ 3. MAGIC BACKGROUND</h3>
            <p className="text-slate-300">Thay đổi phông nền thông minh. Quy trình 2 bước: AI phân tích ánh sáng/góc máy của ảnh nền tham chiếu, sau đó tách chủ thể từ ảnh gốc và hòa trộn vào nền mới với bóng đổ thực tế.</p>
          </section>
          <section>
            <h3 className="text-lg font-bold text-white mb-2">🖌️ 4. MAGIC BRUSH</h3>
            <p className="text-slate-300">Chỉnh sửa cục bộ. Dùng cọ tô lên vùng ảnh bạn muốn thay đổi (ví dụ: bôi lên mắt để đổi màu mắt, bôi lên áo để đổi kiểu áo). Sau đó nhập mô tả thay đổi trong khung prompt.</p>
          </section>
          <section>
            <h3 className="text-lg font-bold text-white mb-2">🎭 5. SAO CHÉP CONCEPT</h3>
            <p className="text-slate-300">Lấy <b>Khuôn mặt</b> từ ảnh 1 áp dụng vào <b>Phong cách</b> của ảnh 2. Thích hợp để tạo ảnh nghệ thuật, cosplay mà vẫn giữ nguyên nhận diện khuôn mặt người thật.</p>
          </section>
          <section>
            <h3 className="text-lg font-bold text-white mb-2">🎞️ 6. DARK ROOM</h3>
            <p className="text-slate-300">Chỉnh màu chuyên nghiệp. <b>Bộ lọc:</b> Áp dụng các màu film kinh điển. <b>Style Match:</b> Tải lên một ảnh có màu bạn thích, AI sẽ tự động "nhái" màu đó sang ảnh của bạn.</p>
          </section>
          <section>
            <h3 className="text-lg font-bold text-white mb-2">🔍 7. UPSCALE</h3>
            <p className="text-slate-300">Sử dụng sức mạnh của <b>Gemini Pro</b> để tăng kích thước ảnh lên 2K hoặc 4K, đồng thời làm nét chi tiết và khử nhiễu.</p>
          </section>
          <section>
            <h3 className="text-lg font-bold text-white mb-2">🕸️ 8. WORKFLOW (NODE)</h3>
            <p className="text-slate-300">Dành cho người dùng nâng cao. Thiết kế quy trình chỉnh sửa bằng sơ đồ kết nối các khối (Nodes). Bạn có thể nối nhiều ảnh vào một khối xử lý và tùy chỉnh sâu các thông số.</p>
          </section>
        </div>
        <div className="p-4 bg-slate-800/30 text-center text-xs text-slate-500 italic border-t border-slate-800">
          Lưu ý: Luôn đảm bảo API Key hợp lệ để có trải nghiệm tốt nhất.
        </div>
      </div>
    </div>
  );

  if (!isKeyVerified) {
    return (
      <div className="min-h-screen bg-[#0f172a] flex items-center justify-center p-4 relative overflow-hidden">
        <div className="relative z-10 w-full max-w-lg bg-slate-900/80 backdrop-blur-xl border border-slate-700 p-8 rounded-3xl shadow-2xl">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-20 h-20 bg-gradient-to-br from-orange-500 to-red-600 rounded-2xl shadow-lg mb-4">
              <svg className="w-10 h-10 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M20 14H18V12H16V10H14V8H10V6H8V4H2V12H4V14H6V16H8V18H10V20H18V18H20V14ZM10 10H12V12H10V10Z" /></svg>
            </div>
            <h1 className="text-3xl font-bold text-white mb-2 tracking-tight">IMAGE <span className="text-orange-500">MAGIC EDITOR</span></h1>
            <p className="text-slate-400">Công cụ chỉnh sửa ảnh AI thế hệ mới.</p>
          </div>
          <div className="space-y-6">
            <button onClick={handleLinkGeminiKey} className="w-full py-4 bg-white hover:bg-slate-100 text-slate-900 font-bold rounded-xl shadow-lg flex items-center justify-center gap-3 transition-all">Kết nối Google AI Studio</button>
            <div className="relative flex items-center justify-center"><div className="h-[1px] bg-slate-700 w-full absolute"></div><span className="bg-slate-900 px-3 text-xs text-slate-500 relative z-10 uppercase font-bold">Hoặc nhập thủ công</span></div>
            <form onSubmit={handleManualKeySubmit} className="space-y-4">
              <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Dán Gemini API Key của bạn..." className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-4 text-white focus:outline-none focus:border-orange-500 transition-all"/>
              <button type="submit" disabled={keyStatus !== 'valid'} className={`w-full py-4 rounded-xl font-bold text-white transition-all ${keyStatus === 'valid' ? 'bg-gradient-to-r from-orange-600 to-red-600 shadow-lg' : 'bg-slate-800 text-slate-500 cursor-not-allowed'}`}>Bắt đầu</button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0f172a] text-slate-200">
      <PresetConfigModal preset={selectedPreset} isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onGenerate={(p) => { setPrompt(p); handleGenerate(p); }} />
      {isGuideOpen && <GuideModal />}

      <header className="border-b border-slate-800 bg-slate-900/50 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 py-4 flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="bg-gradient-to-br from-orange-500 to-red-600 p-2 rounded-lg shadow-lg">
              <svg className="w-6 h-6 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M20 14H18V12H16V10H14V8H10V6H8V4H2V12H4V14H6V16H8V18H10V20H18V18H20V14ZM10 10H12V12H10V10Z" /></svg>
            </div>
            <h1 className="text-xl font-bold text-white tracking-tight hidden sm:block">IMAGE <span className="text-orange-500">MAGIC EDITOR</span></h1>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => setIsGuideOpen(true)} className="text-sm font-bold text-orange-400 hover:text-orange-300 transition-colors px-3 py-1.5 rounded border border-orange-900/50 bg-orange-950/20">Hướng dẫn ❓</button>
            <button onClick={handleReset} className="text-sm font-medium text-slate-400 hover:text-white px-3 py-1.5 rounded hover:bg-slate-800">Làm mới</button>
            <button onClick={handleLogout} className="text-xs font-medium text-slate-400 hover:text-white px-3 py-1.5 rounded border border-slate-700 hover:bg-slate-800">Thoát</button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        <div className="flex gap-2 mb-6 border-b border-slate-800 overflow-x-auto pb-1 custom-scrollbar">
          <button onClick={() => setActiveTab('generate')} className={`px-4 lg:px-6 py-3 text-sm font-bold tracking-wide transition-all border-b-2 whitespace-nowrap ${activeTab === 'generate' ? 'border-orange-500 text-orange-500' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>🎨 TẠO ẢNH</button>
          <button onClick={() => setActiveTab('standard')} className={`px-4 lg:px-6 py-3 text-sm font-bold tracking-wide transition-all border-b-2 whitespace-nowrap ${activeTab === 'standard' ? 'border-orange-500 text-orange-500' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>🛠️ CƠ BẢN</button>
          <button onClick={() => setActiveTab('magic_bg')} className={`px-4 lg:px-6 py-3 text-sm font-bold tracking-wide transition-all border-b-2 whitespace-nowrap ${activeTab === 'magic_bg' ? 'border-orange-500 text-orange-500' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>✨ MAGIC BACKGROUND</button>
          <button onClick={() => setActiveTab('magic_brush')} className={`px-4 lg:px-6 py-3 text-sm font-bold tracking-wide transition-all border-b-2 whitespace-nowrap ${activeTab === 'magic_brush' ? 'border-orange-500 text-orange-500' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>🖌️ MAGIC BRUSH</button>
          <button onClick={() => setActiveTab('magic_concept')} className={`px-4 lg:px-6 py-3 text-sm font-bold tracking-wide transition-all border-b-2 whitespace-nowrap ${activeTab === 'magic_concept' ? 'border-orange-500 text-orange-500' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>🎭 CONCEPT</button>
          <button onClick={() => setActiveTab('dark_room')} className={`px-4 lg:px-6 py-3 text-sm font-bold tracking-wide transition-all border-b-2 whitespace-nowrap ${activeTab === 'dark_room' ? 'border-orange-500 text-orange-500' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>🎞️ DARK ROOM</button>
          <button onClick={() => setActiveTab('upscale')} className={`px-4 lg:px-6 py-3 text-sm font-bold tracking-wide transition-all border-b-2 whitespace-nowrap ${activeTab === 'upscale' ? 'border-orange-500 text-orange-500' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>🔍 UPSCALE</button>
          <button onClick={() => setActiveTab('workflow')} className={`px-4 lg:px-6 py-3 text-sm font-bold tracking-wide transition-all border-b-2 whitespace-nowrap ${activeTab === 'workflow' ? 'border-orange-500 text-orange-500' : 'border-transparent text-slate-500 hover:text-slate-300'}`}>🕸️ WORKFLOW</button>
        </div>

        {activeTab === 'workflow' ? <WorkflowEditor apiKey={getEffectiveKey()} globalSettings={outputSettings} /> : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 h-full min-h-[800px]">
            <div className="lg:col-span-4 flex flex-col gap-6 h-full lg:overflow-y-auto pr-2 custom-scrollbar pb-20">
              {activeTab !== 'upscale' && <OutputSettingsPanel settings={outputSettings} setSettings={setOutputSettings} disabled={mode === EditorMode.PROCESSING} />}
              
              {activeTab === 'generate' && (
                <>
                  <div className="space-y-3">
                    <div><label className="text-xs font-bold text-slate-400 mb-1 block">Phong cách</label><select value={getParamFromPrompt('Style')} onChange={e => setParamInPrompt('Style', e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm">{GEN_STYLES.map(opt => <option key={opt} value={opt}>{opt}</option>)}</select></div>
                    <div className="grid grid-cols-2 gap-3">
                      <div><label className="text-xs font-bold text-slate-400 mb-1 block">Góc máy</label><select value={getParamFromPrompt('Angle')} onChange={e => setParamInPrompt('Angle', e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm">{GEN_ANGLES.map(opt => <option key={opt} value={opt}>{opt}</option>)}</select></div>
                      <div><label className="text-xs font-bold text-slate-400 mb-1 block">Chủ thể</label><select value={getParamFromPrompt('Subject')} onChange={e => setParamInPrompt('Subject', e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-sm">{GEN_SUBJECTS.map(opt => <option key={opt} value={opt}>{opt}</option>)}</select></div>
                    </div>
                  </div>
                  <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} className="w-full h-48 bg-slate-800/50 border border-slate-700 rounded-xl p-4 text-sm font-mono" />
                  <button onClick={() => handleGenerate()} disabled={mode === EditorMode.PROCESSING} className="w-full py-4 rounded-xl font-bold bg-orange-500 text-slate-900">{mode === EditorMode.PROCESSING ? 'Đang tạo...' : 'TẠO ẢNH'}</button>
                </>
              )}

              {activeTab === 'standard' && (
                <>
                  <ImageUploader images={images} setImages={setImages} maxImages={4} />
                  <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Mô tả chỉnh sửa..." className="w-full h-32 bg-slate-800/50 border border-slate-700 rounded-xl p-4 text-sm" />
                  <button onClick={() => handleGenerate()} disabled={mode === EditorMode.PROCESSING} className="w-full py-4 rounded-xl font-bold bg-orange-500 text-slate-900">Thực hiện</button>
                  <PresetButtons onSelect={setSelectedPreset} disabled={mode === EditorMode.PROCESSING} />
                </>
              )}

              {activeTab === 'magic_bg' && (
                <>
                  <section><h2 className="text-xs font-bold text-slate-400 mb-2 uppercase">1. Chủ thể</h2><ImageUploader images={images} setImages={setImages} maxImages={4} /></section>
                  <section><h2 className="text-xs font-bold text-slate-400 mb-2 uppercase">2. Phông nền mới</h2><ImageUploader images={bgImages} setImages={setBgImages} maxImages={1} /></section>
                  <button onClick={handleMagicMerge} className="w-full py-4 rounded-xl font-bold bg-gradient-to-r from-orange-500 to-red-500">Phân tích & Ghép nền</button>
                </>
              )}

              {activeTab === 'magic_brush' && (
                <>
                  <ImageUploader images={brushImages} setImages={setBrushImages} maxImages={1} />
                  {brushImages.length > 0 && <MagicBrushTool ref={magicBrushRef} image={brushImages[0]} />}
                  <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Bôi vùng ảnh và nhập mô tả..." className="w-full h-24 bg-slate-800 border border-slate-700 rounded-xl p-3" />
                  <button onClick={handleMagicBrushEdit} className="w-full py-4 rounded-xl font-bold bg-orange-500 text-slate-900">Chỉnh sửa vùng chọn</button>
                </>
              )}

              {activeTab === 'magic_concept' && (
                <>
                  <section><h2 className="text-xs font-bold text-slate-400 mb-2 uppercase">1. Khuôn mặt</h2><ImageUploader images={conceptFaceImages} setImages={setConceptFaceImages} maxImages={1} /></section>
                  <section><h2 className="text-xs font-bold text-slate-400 mb-2 uppercase">2. Phong cách</h2><ImageUploader images={conceptStyleImages} setImages={setConceptStyleImages} maxImages={1} /></section>
                  <button onClick={handleMagicConceptSwap} className="w-full py-4 rounded-xl font-bold bg-orange-500">Sao chép Concept</button>
                </>
              )}

              {activeTab === 'dark_room' && (
                <>
                  <div className="flex bg-slate-800 p-1 rounded-lg mb-4">
                    <button onClick={() => setDarkRoomMode('filter')} className={`flex-1 py-2 text-xs font-bold rounded-md ${darkRoomMode === 'filter' ? 'bg-slate-600 text-white' : 'text-slate-400'}`}>Bộ lọc</button>
                    <button onClick={() => setDarkRoomMode('match')} className={`flex-1 py-2 text-xs font-bold rounded-md ${darkRoomMode === 'match' ? 'bg-orange-600 text-white' : 'text-slate-400'}`}>Style Match</button>
                  </div>
                  <ImageUploader images={darkRoomImages} setImages={setDarkRoomImages} maxImages={1} />
                  {darkRoomMode === 'filter' ? <FilterGrid selectedId={selectedFilter?.id || null} onSelect={setSelectedFilter} disabled={mode === EditorMode.PROCESSING} /> : <ImageUploader images={styleRefImages} setImages={setStyleRefImages} maxImages={1} />}
                  <button onClick={handleDarkRoomGen} className="w-full py-4 rounded-xl font-bold bg-orange-500">Áp dụng</button>
                </>
              )}

              {activeTab === 'upscale' && (
                <>
                  <ImageUploader images={upscaleImages} setImages={setUpscaleImages} maxImages={1} />
                  <div className="flex bg-slate-800 p-1 rounded-lg"><button onClick={() => setUpscaleRes('2K')} className={`flex-1 py-3 text-sm font-bold rounded-md ${upscaleRes === '2K' ? 'bg-purple-600' : 'text-slate-400'}`}>2K</button><button onClick={() => setUpscaleRes('4K')} className={`flex-1 py-3 text-sm font-bold rounded-md ${upscaleRes === '4K' ? 'bg-purple-600' : 'text-slate-400'}`}>4K</button></div>
                  <button onClick={handleUpscale} className="w-full py-4 rounded-xl font-bold bg-gradient-to-r from-purple-600 to-blue-600">Upscale với Gemini Pro</button>
                </>
              )}
            </div>

            <div className="lg:col-span-8 flex flex-col">
              <GeneratedDisplay imageUrl={generatedImage} mode={mode} errorMsg={errorMsg} />
              {mode === EditorMode.PROCESSING && <p className="text-center mt-4 text-orange-400 animate-pulse">{loadingText}</p>}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default App;