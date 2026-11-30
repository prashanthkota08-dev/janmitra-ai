import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AudioLines, ChevronRight, Languages, Mic, Volume2} from 'lucide-react';
import './style.css';
import {sources, steps, suggest} from './guide.js';
import { VoiceDesk } from './VoiceDesk.jsx';

const tokenKey = 'janmitra-full-case';
const langKey = 'janmitra-full-language';
const blank = {intake:'', status:'new', visits:[]};

async function api(path, {method='GET', data, token}={}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (data && !(data instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/' + path,{method,headers,
    body:data instanceof FormData ? data : data ? JSON.stringify(data) : undefined});
  if (!response.ok) throw Object.assign(new Error('API request failed'),{status:response.status});
  if (response.status === 204) return;
  if (response.headers.get('content-type')?.includes('audio/')) return response.blob();
  return response.json();
}

function App(){
  const [language,setLanguage] = useState(() => localStorage.getItem(langKey) || '');
  const [mode,setMode] = useState(() => localStorage.getItem('janmitra-full-mode') || '');
  const [offlineSpeech,setOfflineSpeech] = useState(false);
  const [teluguNeural,setTeluguNeural] = useState(false);
  const [screen,setScreen] = useState('intake');
  const [caseData,setCase] = useState(blank);
  const [token,setToken] = useState(() => localStorage.getItem(tokenKey));
  const [ready,setReady] = useState(!token);
  const [provider,setProvider] = useState(false);
  const [note,setNote] = useState('');
  const [outcome,setOutcome] = useState('new');
  const [date,setDate] = useState('');
  const [draft,setDraft] = useState(null);
  const [turn,setTurn] = useState(0);
  const [notice,status] = useState('');
  const [busy,setBusy] = useState(false);
  const [listening,setListening] = useState(false);
  const [settings,setSettings] = useState(false);
  const [verifying,setVerifying] = useState(false);
  const noteField = useRef(null);
  const active = useRef(null);
  const pendingToken = useRef(null);
  const audioPlayer = useRef(null);
  const playbackRequest = useRef(0);
  const t = (en,te) => language === 'te-IN' ? te : en;
  const plan = (state) => steps[state][language === 'te-IN' ? 1 : 0];

  const states = {
    new:t('Preparing to apply','దరఖాస్తుకు సిద్ధమవుతున్నారు'),
    pending:t('Application pending','దరఖాస్తు పెండింగ్‌లో ఉంది'),
    missing:t('Document requested','పత్రం అడిగారు'),
    unclear:t('Needs clarification','స్పష్టత కావాలి'),
    received:t('Certificate received','ధృవీకరణ పత్రం అందింది')
  };
  const tabs = {
    intake:t('Start','ప్రారంభం'),
    rehearsal:t('Rehearse','సాధన'),
    visit:t('After the visit','సందర్శన తర్వాత'),
    case:t('My case','నా దరఖాస్తు')
  };
  const prompts = [
    t('What brings you here?','మీరు ఎందుకు వచ్చారు?'),
    t('When did you apply? Do you have the receipt?','ఎప్పుడు దరఖాస్తు చేశారు? రసీదు ఉందా?'),
    t('Try saying: Please tell me why my application is pending and exactly what I should do next.','ఇలా అడగండి: నా దరఖాస్తు ఎందుకు పెండింగ్‌లో ఉందో, తర్వాత నేను ఏం చేయాలో స్పష్టంగా చెప్పండి.')
  ];

  function choose(value) {
    active.current?.cancel();
    localStorage.setItem(langKey,value);
    setLanguage(value);
  }

  useEffect(() => {
    document.documentElement.lang = language.split('-')[0] || 'en';
  }, [language]);

  useEffect(() => {
    api('health').then(data => {
      setProvider(data.speech);setOfflineSpeech(data.offline_speech);setTeluguNeural(data.telugu_neural);
    }).catch(() => {});
    if (!token) return;
    api('case',{token}).then(data => {
      setCase(data); setNote(data.intake); setOutcome(data.status === 'new' ? 'new' : 'pending');
      if (data.intake || data.visits.length) setScreen('case');
      setReady(true);
    }).catch(error => {
      if (error.status === 401) {
        localStorage.removeItem(tokenKey); setToken(null); setReady(true);
      } else {
        status('Case unavailable. Reload to retry. / దరఖాస్తు వివరాలు అందుబాటులో లేవు. మళ్లీ లోడ్ చేయండి.');
      }
    });
  }, []);

  function changeScreen(next) {
    active.current?.cancel();
    status(''); setDraft(null); setTurn(0); setDate('');
    setNote(next === 'intake' ? caseData.intake : '');
    setOutcome(next === 'intake' && caseData.status === 'new' ? 'new' : next === 'intake' ? 'pending' : 'unclear');
    setScreen(next);
  }

  async function getToken() {
    if (token) return token;
    pendingToken.current ??= api('cases',{method:'POST'}).then(data => {
      localStorage.setItem(tokenKey,data.token);
      setToken(data.token);
      return data.token;
    }).finally(() => { pendingToken.current = null; });
    return pendingToken.current;
  }

  function stopPlayback() {
    playbackRequest.current += 1;
    if (audioPlayer.current) audioPlayer.current.pause();
    window.speechSynthesis?.cancel();
  }

  async function say(text) {
    stopPlayback();
    const request = playbackRequest.current;
    const voice = window.speechSynthesis?.getVoices().find(item => item.lang.toLowerCase().startsWith(language.slice(0,2)));
    if (!(language === 'te-IN' && teluguNeural) && (voice || (language === 'en-IN' && window.speechSynthesis))) {
      const message = new SpeechSynthesisUtterance(text);
      message.lang=language;
      message.rate=0.87;
      if (voice) message.voice=voice;
      speechSynthesis.speak(message);
      return;
    }
    if (provider || offlineSpeech) {
      try {
        const result = await api('speech/speak',{method:'POST',token:provider?await getToken():undefined,data:{text,language}});
        if (request !== playbackRequest.current) return;
        const url = URL.createObjectURL(result);
        const audio = new Audio(url);
        audioPlayer.current = audio;
        const release = () => URL.revokeObjectURL(url);
        audio.onended=release; audio.onpause=release; audio.onerror=release;
        try { await audio.play(); } catch (error) { release(); throw error; }
        return;
      } catch {}
    }
    if (request === playbackRequest.current) status(t('This device has no compatible voice.','ఈ పరికరంలో తెలుగు స్వరం అందుబాటులో లేదు.'));
  }

  function updateNote(value) { setNote(value.slice(0,1200)); setDraft(null); }

  async function microphone(receive) {
    if (active.current) { active.current.stop(); return; }
    stopPlayback();
    const onText = (value) => {
      if (typeof receive === 'function') { receive(value); return; }
      setNote(previous => [previous,value].filter(Boolean).join(' ').slice(0,1200));
      setDraft(null);
    };
    const failed = () => status(t('Voice input is unavailable. Try installed Wispr Flow or type.','మైక్ అందుబాటులో లేదు. Wispr Flow వాడండి లేదా టైప్ చేయండి.'));
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const finish = () => { active.current = null; setListening(false); };
    if (!provider && Recognition) {
      const recognition = new Recognition();
      recognition.lang = language;
      let timer;
      let replied = false;
      recognition.onresult = event => {replied = true;onText(event.results[0][0].transcript);};
      recognition.onerror = () => {replied = true;failed();};
      recognition.onend = () => {
        clearTimeout(timer);
        finish();
        if (!replied) status(t('I did not hear a reply. Try again or use Wispr Flow.','సమాధానం వినిపించలేదు. మళ్లీ ప్రయత్నించండి లేదా Wispr Flow వాడండి.'));
      };
      try {
        recognition.start();
        active.current = {stop:() => recognition.stop(),cancel:() => {
          clearTimeout(timer); recognition.onresult=null; recognition.onerror=null; recognition.onend=null;
          recognition.abort(); finish();
        }};
        timer = setTimeout(() => {
          active.current?.cancel();
          status(t('No transcript arrived. Try again or use Wispr Flow.','మాటలు వచనంగా రాలేదు. మళ్లీ ప్రయత్నించండి లేదా Wispr Flow వాడండి.'));
        }, 18000);
        setListening(true);
      } catch { failed(); }
      return;
    }
    if (!provider || !navigator.mediaDevices || !window.MediaRecorder) { failed(); return; }
    const job = {cancelled:false, stop(){}, cancel(){this.cancelled=true; this.stop();}};
    active.current = job;
    setListening(true);
    let stream;
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if (job.cancelled) { stream.getTracks().forEach(track=>track.stop()); finish(); return; }
      const recorder=new MediaRecorder(stream);
      const chunks=[];
      let timer;
      job.stop = () => { if(recorder.state==='recording') recorder.stop(); };
      recorder.ondataavailable=event=>chunks.push(event.data);
      recorder.onstop=async()=>{
        clearTimeout(timer);
        stream.getTracks().forEach(track=>track.stop());
        try {
          if(job.cancelled) return;
          const data=new FormData();
          data.set('audio',new Blob(chunks,{type:recorder.mimeType}),'recording');
          data.set('language',language);
          const result=await api('speech/transcribe',{method:'POST',token:await getToken(),data});
          if(!job.cancelled) onText(result.transcript);
        } catch { if(!job.cancelled) failed(); }
        finally { if(active.current===job) finish(); }
      };
      recorder.start();
      timer=setTimeout(job.stop,25000);
    } catch { stream?.getTracks().forEach(track=>track.stop()); if(active.current===job) finish(); failed(); }
  }

  async function persist(item){
    const currentToken=await getToken();
    const updated=await api(item.kind==='visit'?'case/visits':'case/intake',{
      method:item.kind==='visit'?'POST':'PUT',token:currentToken,data:item.payload
    });
    setCase(updated);
    return updated;
  }

  async function save(){
    if (!draft || busy) return;
    setBusy(true);
    try {
      await persist(draft); changeScreen('case');
    } catch {
      status(t('The case could not be saved. Your draft is still here.','దరఖాస్తు వివరాలు సేవ్ కాలేదు. మీరు నమోదు చేసిన వివరాలు ఇక్కడే ఉన్నాయి.'));
    } finally { setBusy(false); }
  }

  async function suggestVisit() {
    const content = note.trim();
    if (!content) return;
    setDraft(null);
    let candidate = suggest(content);
    if (provider) {
      setVerifying(true);
      try {
        const result = await api('case/suggest', {
          method:'POST', token:await getToken(), data:{note:content}
        });
        candidate = result.outcome;
      } catch {
        status(t('Used local matching. Review the result.','స్థానిక సూచనను వాడాం. ఫలితాన్ని పరిశీలించండి.'));
      } finally { setVerifying(false); }
    }
    setOutcome(candidate);
  }

  function review(){
    const content=note.trim();
    if (!content) { noteField.current?.focus(); return; }
    if (screen==='visit') {
      setDraft({kind:'visit',payload:{note:content,outcome,follow_up:date||null,request_id:crypto.randomUUID()}});
    } else {
      setDraft({kind:'intake',payload:{note:content,status:outcome}});
    }
  }

  async function removeCase(){
    if (!token || !confirm(t('Permanently delete this case and its visits?','ఈ దరఖాస్తు మరియు సందర్శన వివరాలను శాశ్వతంగా తొలగించాలా?'))) return;
    try {
      await api('case',{method:'DELETE',token});
      localStorage.removeItem(tokenKey); setToken(null); setCase(blank); setSettings(false);
      changeScreen('intake'); setNote(''); setOutcome('new');
    } catch { status(t('Could not delete the case.','దరఖాస్తు వివరాలు తొలగించలేకపోయాం.')); }
  }

  function selectMode(next) {
    active.current?.cancel();
    stopPlayback();
    status('');
    localStorage.setItem('janmitra-full-mode',next);
    setMode(next);
  }

  if (!language) return <>
    <header className="masthead"><div className="top"><span className="brand">JanMitra<span> AI</span></span></div></header>
    <main className="welcome">
      <div className="welcome-copy">
        <p className="eyebrow">Telangana · Income certificate</p>
        <h1 lang="te">మీ భాషను ఎంచుకోండి</h1>
        <p className="welcome-translation">Choose your language</p>
      </div>
      <div className="language-options">
        <button lang="te" onClick={()=>choose('te-IN')}>తెలుగు<ChevronRight aria-hidden="true" size={22}/></button>
        <button lang="en" onClick={()=>choose('en-IN')}>English<ChevronRight aria-hidden="true" size={22}/></button>
      </div>
    </main>
  </>;

  if (!mode) return <>
    <header className="masthead"><div className="top"><span className="brand">JanMitra<span> AI</span></span></div></header>
    <main className="welcome">
      <div className="welcome-copy">
        <p className="eyebrow">{t('Telangana · Income certificate','తెలంగాణ · ఆదాయ ధృవీకరణ పత్రం')}</p>
        <h1>{t('How would you like to continue?','ఎలా కొనసాగాలనుకుంటున్నారు?')}</h1>
      </div>
      <div className="mode-options">
        <button onClick={()=>selectMode('voice')}><Mic aria-hidden="true"/><span><strong>{t('Use my voice','మాట్లాడి కొనసాగించండి')}</strong><small>{t('Speak your answers and hear each step.','మాట్లాడి సమాధానం చెప్పండి. ప్రతి అడుగూ వినండి.')}</small></span><ChevronRight aria-hidden="true"/></button>
        <button onClick={()=>selectMode('manual')}><span><strong>{t('Manual entry','మీరే నమోదు చేయండి')}</strong><small>{t('Use the screen and enter answers yourself.','తెరపై సూచనలు చూసి సమాధానాలు నమోదు చేయండి.')}</small></span><ChevronRight aria-hidden="true"/></button>
        <button className="text-button" onClick={()=>{localStorage.removeItem(langKey);setLanguage('');}}>{t('Change language','భాష మార్చండి')}</button>
      </div>
    </main>
  </>;

  const voiceButtons = <div className="actions">
    <button type="button" disabled={busy||verifying} className="dictate inline-flex items-center gap-2" onClick={()=>{
      noteField.current?.focus();
      status(t('Use your Wispr Flow shortcut or mobile keyboard, then review the text.','Wispr Flow షార్ట్‌కట్ లేదా మొబైల్ కీబోర్డ్ ఉపయోగించి, వచ్చిన వాక్యాన్ని చూడండి.'));
    }}><AudioLines size={18}/>{t('Dictate with Wispr Flow','Wispr Flow తో మాట్లాడండి')}</button>
    <button type="button" className="inline-flex items-center gap-2" disabled={busy||verifying} onClick={microphone}><Mic size={18}/>{listening?t('Stop listening','వినడం ఆపండి'):t('Microphone','మైక్')}</button>
  </div>;
  const input = (label) => <><label htmlFor="voice-note">{label}</label>
    <textarea id="voice-note" ref={noteField} value={note} maxLength={1200} disabled={busy||verifying}
      onChange={event=>updateNote(event.target.value)}/>{voiceButtons}</>;
  const speakButton=(label, text)=><button className="inline-flex items-center gap-2" onClick={()=>say(text)}><Volume2 size={17}/>{label}</button>;
  const nextStep=<div className="callout"><strong>{t('Your next step','మీ తదుపరి అడుగు')}</strong><p>{plan(caseData.status)}</p>
    {speakButton(t('Hear next step','తదుపరి అడుగు వినండి'),plan(caseData.status))}</div>;

  return <><header className="masthead"><div className="top">
    <a href="/" className="brand">JanMitra<span> AI</span></a>
    <div className="top-actions">
      <button onClick={()=>selectMode(mode==='voice'?'manual':'voice')}>{mode==='voice'?t('Manual entry','తెరపై నమోదు'):t('Use my voice','మాట్లాడి కొనసాగించండి')}</button>
      <button className="inline-flex items-center gap-2" onClick={()=>setSettings(!settings)}><Languages size={18}/>{t('Language','భాష')}</button>
    </div>
  </div></header><main>
    {settings && <div className="language-settings actions"><button lang="te" onClick={()=>{choose('te-IN');setSettings(false);}}>తెలుగు</button>
      <button lang="en" onClick={()=>{choose('en-IN');setSettings(false);}}>English</button></div>}
    {ready&&<div hidden={mode!=='voice'}><VoiceDesk enabled={mode==='voice'} language={language} t={t} plan={plan}
      caseData={caseData} states={states} prompts={prompts} say={say} microphone={microphone}
      listening={listening} notice={notice} status={status} persist={persist} onManual={(target, text, result)=>{
        changeScreen(target);
        if (text) setNote(text);
        if (result) setOutcome(result);
        selectMode('manual');
      }}/></div>}
    <div hidden={mode!=='manual'}><section className="hero">
      <p className="eyebrow">{t('Telangana Revenue services','తెలంగాణ రెవెన్యూ సేవలు')}</p>
      <h1>{t('Income certificate help','ఆదాయ ధృవీకరణ పత్రం సహాయం')}</h1>
      <p>{t('Prepare for your visit. Say what happened. Hear what to do next.','కార్యాలయ సందర్శనకు సిద్ధం కండి. ఏం జరిగిందో చెప్పండి. తర్వాత ఏం చేయాలో వినండి.')}</p>
    </section>
    {ready&&<div className="workspace"><nav aria-label={t('Journey','సేవ దశలు')}>
      {Object.entries(tabs).map(([id,label])=><button key={id} disabled={busy||verifying} aria-current={screen===id?'step':undefined} onClick={()=>changeScreen(id)}>{label}<ChevronRight size={16} aria-hidden="true"/></button>)}
    </nav>
    <section className="card">
      <h2>{tabs[screen]}</h2>
      {screen==='intake'&&<>
        {input(t('Tell us what you need','మీకు ఏం కావాలో చెప్పండి'))}
        <label htmlFor="outcome">{t('Have you applied?','దరఖాస్తు చేశారా?')}</label>
        <select id="outcome" disabled={busy||verifying} value={outcome} onChange={event=>{setOutcome(event.target.value);setDraft(null);}}>
          {['new','pending','unclear'].map(key=><option key={key} value={key}>{states[key]}</option>)}
        </select>
        <button className="primary" onClick={review} disabled={busy||listening}>{t('Review intake','వివరాలు నిర్ధారించండి')}</button>
      </>}
      {screen==='rehearsal'&&<>
        <p>{t('Simulated officer','సాధన కోసం అధికారి')}</p><p>{prompts[turn]}</p>
        {speakButton(t('Hear prompt','ప్రశ్న వినండి'),prompts[turn])}
        {turn<2&&input(t('Practise your answer','మీ సమాధానం సాధన చేయండి'))}
        <button className="primary" disabled={listening} onClick={()=>{
          if(turn===2){ changeScreen('visit'); return; }
          if (!note.trim()) { noteField.current?.focus(); return; }
          setTurn(turn+1); setNote(''); say(prompts[turn+1]);
        }}>{t('Continue practice','సాధన కొనసాగించండి')}</button>
      </>}
      {screen==='visit'&&(caseData.status==='received'?nextStep:<>
        {input(t('What did the office tell you?','కార్యాలయంలో మీకు ఏం చెప్పారు?'))}
        <label htmlFor="outcome">{t('Choose what happened','ఏం జరిగిందో ఎంచుకోండి')}</label>
        <select id="outcome" disabled={busy||verifying} value={outcome} onChange={event=>{setOutcome(event.target.value);setDraft(null);}}>
          {['unclear','missing','pending','received'].map(key=><option key={key} value={key}>{states[key]}</option>)}
        </select>
        <label htmlFor="follow-up">{t('Follow-up date, if the office gave one','కార్యాలయం తెలిపిన తదుపరి తేదీ ఉంటే నమోదు చేయండి')}</label>
        <input type="date" id="follow-up" disabled={busy||verifying} value={date} onChange={event=>{setDate(event.target.value);setDraft(null);}}/>
        <div className="actions">
          <button disabled={busy||listening||verifying} onClick={suggestVisit}>{verifying?t('Checking note','గమనికను పరిశీలిస్తున్నాం'):t('Suggest outcome','ఫలితాన్ని సూచించండి')}</button>
          <button className="primary" disabled={busy||listening||verifying} onClick={review}>{t('Review visit','సందర్శన వివరాలు చూడండి')}</button>
        </div>
      </>)}
      {draft&&<div className="callout">
        <strong>{t('Your account. Check before saving.','మీరు చెప్పిన వివరాలు. సేవ్ చేసే ముందు చూడండి.')}</strong>
        <p>{draft.payload.note}</p>
        <p>{states[draft.payload.outcome||draft.payload.status]} {draft.payload.follow_up}</p>
        {draft.kind==='visit'&&<p>{plan(draft.payload.outcome)}</p>}
        <div className="actions">
          {speakButton(t('Read back','చదివి వినిపించండి'),[draft.payload.note, states[draft.payload.outcome||draft.payload.status], draft.payload.follow_up].filter(Boolean).join('. '))}
          <button className="primary" disabled={busy||listening} onClick={save}>{t('Confirm and save','నిర్ధారించి సేవ్ చేయండి')}</button>
        </div>
      </div>}
      {screen==='case'&&<>
        <p>{states[caseData.status]}</p>{nextStep}
        {caseData.intake&&<p>{caseData.intake}</p>}
        {caseData.visits.map((visit,index)=><article key={index} className="entry">
          <strong>{states[visit.outcome]}</strong><p>{visit.note}</p>
          {visit.follow_up&&<p>{t('Follow-up date','తదుపరి తేదీ')} {visit.follow_up}</p>}
          {speakButton(t('Hear visit note','సందర్శన వివరాలు వినండి'),visit.note)}
        </article>)}
        {token&&<button onClick={removeCase}>{t('Delete my case','నా దరఖాస్తు వివరాలు తొలగించండి')}</button>}
      </>}
      <p role="status" className="status" hidden={!notice}>{notice}</p>
    </section></div>}</div>
    {!ready&&<p role="status" className="status">{notice||t('Opening your case…','మీ దరఖాస్తు తెరుస్తున్నాం…')}</p>}
    <section className="sources"><p>{t('JanMitra is independent. Case notes are saved on its server. Dictation and playback providers may process your content when used.','జనమిత్ర స్వతంత్ర సేవ. వివరాలు సర్వర్‌లో సేవ్ అవుతాయి. డిక్టేషన్ లేదా చదివి వినిపించే సేవలు వాడినప్పుడు అవి మీ వివరాలను ప్రాసెస్ చేయవచ్చు.')}</p>
      {sources.map(([name,url])=><a key={url} href={url} target="_blank" rel="noreferrer">{name}</a>)}</section>
  </main></>;
}

createRoot(document.getElementById('root')).render(<App/>);
