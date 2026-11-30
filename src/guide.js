export const sources = [
  ['Telangana State Services', 'https://www.telangana.gov.in/services/state-services/'],
  ['MeeSeva case status', 'https://www.meeseva.telangana.gov.in/meeseva/home.htm']
];

export const steps = {
  new: ['Open Telangana State Services and find the income certificate application under Revenue. Ask MeeSeva which documents apply to your case.', 'తెలంగాణ ప్రభుత్వ సేవలలో రెవెన్యూ విభాగం కింద ఆదాయ ధృవీకరణ పత్రం దరఖాస్తును చూడండి. మీకు ఏ పత్రాలు అవసరమో మీసేవలో అడగండి.'],
  pending: ['Check your application status on MeeSeva. Keep any receipt or application number handy when asking about the delay.', 'మీసేవలో మీ దరఖాస్తు స్థితిని చూడండి. ఆలస్యం గురించి అడిగేటప్పుడు రసీదు లేదా దరఖాస్తు నంబరు దగ్గర ఉంచుకోండి.'],
  missing: ['Ask which exact document is needed and where to submit it. Take your receipt if you have one.', 'ఏ పత్రం కావాలో, ఎక్కడ ఇవ్వాలో అడగండి. రసీదు ఉంటే తీసుకెళ్లండి.'],
  unclear: ['Ask MeeSeva or the office to repeat the exact instruction. Confirm the next step before making another visit.', 'మీసేవలో లేదా కార్యాలయంలో సూచనను మళ్లీ స్పష్టంగా చెప్పమని అడగండి. మళ్లీ వెళ్లే ముందు ఏం చేయాలో నిర్ధారించుకోండి.'],
  received: ['You marked your certificate as received.', 'మీకు ధృవీకరణ పత్రం అందిందని నమోదు చేశారు.']
};

export function suggest(note) {
  if (/missing|supporting document|పత్రం.*(కావాలి|అడిగ|తేవ|తీసుకురా)|డాక్యుమెంట్/i.test(note)) return 'missing';
  if (/pending|still processing|under review|పెండింగ్|పరిశీలనలో/i.test(note)) return 'pending';
  return 'unclear';
}
