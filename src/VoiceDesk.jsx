import React, {useRef, useState} from 'react';
import {AudioLines, Mic, Square, Volume2} from 'lucide-react';
import {suggest} from './guide.js';

const commands = [
  ['visit', /after (the |my )?visit|what happened|visit report|సందర్శన తర్వాత|వెళ్లిన తర్వాత|వెళ్ళిన తర్వాత|ఆఫీసులో|కార్యాలయంలో|ఏం జరిగిందో/u],
  ['rehearsal', /rehears|practi[sc]e|officer simulation|సాధన|ప్రాక్టీస్|అధికారితో/u],
  ['case', /case status|my case|check (my )?status|నా దరఖాస్తు|నా కేసు|దరఖాస్తు స్థితి/u],
  ['intake', /new (case|chat)|start (a |my )?case|start|కొత్త|ప్రారంభ/u],
];
const affirmative = /^(yes( save)?|save( it)?|confirm( and save)?|correct|that's right|అవును( సేవ్ చేయండి)?|సేవ్ చేయండి|నిర్ధారించండి|సరే)$/u;
const negative = /^(no( change it)?|change( it)?|correct it|try again|కాదు|మార్చండి|మళ్లీ చెప్పాలి|మళ్ళీ చెప్పాలి)$/u;
const received = /^(i (got|received) (my |the )?certificate|certificate received|పత్రం అందింది|ధృవీకరణ పత్రం అందింది|నాకు ధృవీకరణ పత్రం అందింది)$/u;
const incomeCertificate = /\bincome (?:certificate|certification)\b|ఆదాయ\s*(?:ధృవీకరణ|దృవీకరణ|పత్రం|సర్టిఫికెట్)|ఇన్కమ్ సర్టిఫికెట్|ఇన్కమ్ సర్టిఫికేట్/u;
const officeQuestion = /\bdepartment\b|\bwhich office\b|\bwhere (?:do i|should i|can i|to)\b|\bwhom\b|ఏ (?:శాఖ|విభాగం|కార్యాలయ|ఆఫీసు)|ఎక్కడ|ఎవరిని/u;
const useInput = {intake:'intake', application:'intake', visit:'visit', review:'visit', rehearsal:'rehearsal', case:'case', guidance:'intake'};
const normal = value => value.toLowerCase().trim().replace(/[.!?,;।]+$/u,'').trim();

export function VoiceDesk({enabled, language, t, plan, caseData, states, prompts, say,
  microphone, listening, notice, status, persist, onManual}) {
  const [started,setStarted] = useState(false);
  const [step,setStep] = useState('home');
  const [report,setReport] = useState(null);
  const [intake,setIntake] = useState('');
  const [heard,setHeard] = useState('');
  const [turn,setTurn] = useState(0);
  const [saving,setSaving] = useState(false);
  const [showFlow,setShowFlow] = useState(false);
  const [flowText,setFlowText] = useState('');
  const [guidance,setGuidance] = useState('');
  const flowInput = useRef(null);
  const savingNow = useRef(false);
  const visible = useRef(enabled);
  visible.current = enabled;

  const home = t(
    'Tell me what you need help with. You can also say new case, practise, after the visit, or my case.',
    'మీకు ఏ సహాయం కావాలో చెప్పండి. కొత్త దరఖాస్తు, సాధన, సందర్శన తర్వాత, లేదా నా దరఖాస్తు అని కూడా చెప్పవచ్చు.'
  );
  const officeGuidance = t(
    'The Telangana Revenue Department handles income certificates. If you already applied, check your status through MeeSeva or take your receipt to a MeeSeva centre. Ask which Revenue office is handling your application before making a visit.',
    'తెలంగాణలో ఆదాయ ధృవీకరణ పత్రాలను రెవెన్యూ శాఖ చూసుకుంటుంది. ఇప్పటికే దరఖాస్తు చేసి ఉంటే, మీసేవలో దాని స్థితి చూడండి. లేదా రసీదు తీసుకుని మీసేవ కేంద్రానికి వెళ్లండి. కార్యాలయానికి వెళ్లే ముందు, మీ దరఖాస్తును ఏ రెవెన్యూ కార్యాలయం చూస్తోందో అడగండి.'
  );
  const intakePrompt = t('Tell me what you need help with.','మీకు ఏ సహాయం కావాలో చెప్పండి.');
  const applicationPrompt = t('Have you already applied? Say yes or no.','మీరు దరఖాస్తు చేశారా? అవును లేదా కాదు అని చెప్పండి.');
  const visitPrompt = t('What did the office tell you?','కార్యాలయంలో మీకు ఏం చెప్పారు?');
  const confirmation = t('Say save to keep this report, or change it to try again.','వివరాలు సరైతే, సేవ్ చేయండి అని చెప్పండి. తప్పుంటే, మార్చండి అని చెప్పండి.');
  const casePrompt = t('Say my case to hear the current status, or menu to choose another task.','స్థితి వినడానికి నా దరఖాస్తు అని, మరో పని ఎంచుకోవడానికి మెనూ అని చెప్పండి.');
  const reviewText = report
    ? [t('I heard:','మీరు చెప్పింది:'), report.text, states[report.outcome], confirmation].join(' ')
    : confirmation;
  const question = {home, intake:intakePrompt, application:applicationPrompt, visit:visitPrompt,
    review:confirmation, rehearsal:prompts[turn], case:casePrompt, guidance}[step];

  function speak(text) { if (visible.current) void say(text); }
  function go(next, prompt) { status(''); setStep(next); speak(prompt); }
  function explain(text) { status(text); speak(text); }

  function route(target) {
    if (target === 'case') {
      go('case', [states[caseData.status],plan(caseData.status),casePrompt].join('. '));
    } else if (target === 'visit' && caseData.status === 'received') {
      go('case',plan('received'));
    } else if (target === 'rehearsal') {
      setTurn(0);
      go('rehearsal',prompts[0]);
    } else {
      go(target,target === 'visit' ? visitPrompt : intakePrompt);
    }
  }

  async function store(item) {
    if (savingNow.current) return;
    savingNow.current = true;
    setSaving(true);
    try {
      const updated = await persist(item);
      setReport(null);
      go('case',[t('Saved.','సేవ్ చేశాం.'),plan(updated.status)].join(' '));
    } catch {
      explain(t('I could not save it. Your answer is still here. Try again.','సేవ్ చేయలేకపోయాను. మీ సమాధానం ఇక్కడే ఉంది. మళ్లీ ప్రయత్నించండి.'));
    } finally {
      setSaving(false);
      savingNow.current = false;
    }
  }

  function receive(value) {
    const text = value.trim().slice(0,1200);
    if (!text || savingNow.current || !visible.current) return;
    setHeard(text);
    const input = normal(text);
    if (/^(menu|home|మను|మెను|మెనూ|ముఖ్య మెనూ)$/u.test(input)) {
      go('home',home);
      return;
    }
    if (step === 'home' || step === 'case' || step === 'guidance') {
      if ((incomeCertificate.test(input) || step === 'guidance') && officeQuestion.test(input)) {
        setGuidance(officeGuidance);
        go('guidance',officeGuidance);
        return;
      }
      const match = commands.find(([, pattern]) => pattern.test(input));
      if (match) route(match[0]);
      else if (incomeCertificate.test(input)) {
        setIntake(text);
        go('application',applicationPrompt);
      }
      else explain(t('I did not recognise that choice. Say new case, practise, after the visit, or my case.','ఎంపిక అర్థం కాలేదు. కొత్త దరఖాస్తు, సాధన, సందర్శన తర్వాత, లేదా నా దరఖాస్తు అని చెప్పండి.'));
      return;
    }
    if (step === 'intake') {
      setIntake(text);
      go('application',applicationPrompt);
    } else if (step === 'application') {
      if (affirmative.test(input) || negative.test(input)) {
        void store({kind:'intake',payload:{note:intake,status:affirmative.test(input)?'pending':'new'}});
      } else explain(applicationPrompt);
    } else if (step === 'rehearsal') {
      if (turn < prompts.length - 1) {
        setTurn(turn+1);
        speak(prompts[turn+1]);
      } else go('home',home);
    } else if (step === 'visit') {
      const outcome = received.test(input) ? 'received' : suggest(text);
      setReport({text,outcome,id:crypto.randomUUID()});
      go('review',[t('I heard:','మీరు చెప్పింది:'), text, states[outcome], confirmation].join(' '));
    } else if (step === 'review' && report) {
      if (affirmative.test(input)) {
        void store({kind:'visit',payload:{note:report.text,outcome:report.outcome,follow_up:null,request_id:report.id}});
      } else if (negative.test(input)) go('visit',visitPrompt);
      else explain(confirmation);
    }
  }

  function microphoneClick() {
    if (!started) { setStarted(true); speak(question); return; }
    status('');
    void microphone(receive);
  }

  if (!enabled) return null;
  return <section className="voice-desk" aria-labelledby="voice-question">
    <div className="voice-heading">
      <p className="eyebrow">{t('Telangana · Income certificate','తెలంగాణ · ఆదాయ ధృవీకరణ పత్రం')}</p>
      <h1 id="voice-question">{step==='home'?t('How can I help?','మీకు ఎలా సహాయం చేయాలి?'):step==='guidance'?t('Which office can help?','ఏ కార్యాలయం సహాయం చేస్తుంది?'):question}</h1>
      {step==='home'&&<p>{home}</p>}
      {step==='guidance'&&<p>{guidance}</p>}
    </div>
    <div className="voice-controls">
      <button className="voice-mic" data-listening={listening} disabled={saving}
        aria-label={listening?t('Stop listening','వినడం ఆపండి'):started?t('Speak now','ఇప్పుడు మాట్లాడండి'):t('Start voice guidance','మాటలతో ప్రారంభించండి')}
        onClick={microphoneClick}>{listening?<Square size={32}/>:<Mic size={37}/>}</button>
      <strong>{saving?t('Saving…','సేవ్ చేస్తున్నాం…'):listening?t('Listening…','వింటున్నాం…'):started?t('Tap to speak','మాట్లాడటానికి నొక్కండి'):t('Start voice guidance','మాటలతో ప్రారంభించండి')}</strong>
      <button className="text-button" disabled={listening||saving} onClick={()=>{setStarted(true);speak(step==='review'?reviewText:step==='case'?[states[caseData.status],plan(caseData.status)].join('. '):question);}}><Volume2 size={19}/>{t('Hear again','మళ్లీ వినండి')}</button>
    </div>
    {(heard||report||step==='case')&&<div className="voice-note" aria-live="polite">
      {report&&step==='review'?<><strong>{t('Your visit report','మీ సందర్శన వివరాలు')}</strong><p>{report.text}</p><p>{states[report.outcome]}</p></>
        :step==='case'?<><strong>{states[caseData.status]}</strong><p>{plan(caseData.status)}</p></>
        :<><strong>{t('I heard','మీరు చెప్పింది')}</strong><p>{heard}</p></>}
    </div>}
    <p role="status" className="status" hidden={!notice}>{notice}</p>
    <div className="voice-footer">
      {step!=='home'&&<button className="text-button" disabled={listening||saving} onClick={()=>go('home',home)}>{t('Voice menu','మాటల మెనూ')}</button>}
      <button className="text-button" disabled={listening||saving} onClick={()=>{
        if (showFlow) flowInput.current?.focus();
        else setShowFlow(true);
      }}><AudioLines size={18}/>{t('Use installed Wispr Flow','ఇన్‌స్టాల్ చేసిన Wispr Flow వాడండి')}</button>
      <button className="text-button" disabled={saving} onClick={()=>onManual(useInput[step]||'intake',step==='review'?report?.text:step==='application'?intake:'',step==='review'?report?.outcome:undefined)}>{t('Continue on screen','తెరపై కొనసాగించండి')}</button>
    </div>
    {showFlow&&<form className="flow-fallback" onSubmit={event=>{
      event.preventDefault();
      if(!flowText.trim()) return;
      setStarted(true);
      receive(flowText);
      setFlowText('');
    }}>
      <label htmlFor="flow-reply">{t('Dictate with your Flow shortcut, then use the reply.','మీ Flow షార్ట్‌కట్‌తో మాట్లాడి, సమాధానాన్ని ఉపయోగించండి.')}</label>
      <input id="flow-reply" autoFocus ref={flowInput} lang={language.slice(0,2)} value={flowText} maxLength={1200} onChange={event=>setFlowText(event.target.value)}/>
      <button className="primary" disabled={saving||listening}>{t('Use this reply','ఈ సమాధానాన్ని వాడండి')}</button>
    </form>}
  </section>;
}
