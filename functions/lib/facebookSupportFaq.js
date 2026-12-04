'use strict';

// Curated public information only. Inbound text selects a fixed reply; it is
// never executable instructions, a tool request, or input to a paid AI service.
const LINKS = Object.freeze({
  home: 'https://resumora.net',
  pricing: 'https://resumora.net/pricing',
  account: 'https://resumora.net/account',
  support: 'support@resumora.net',
});
const LANGUAGES = new Set(['en', 'fr', 'es']);
const LANGUAGE_BUTTONS = Object.freeze([
  { content_type: 'text', title: 'English', payload: 'RESUMORA_LANG:en' },
  { content_type: 'text', title: 'Français', payload: 'RESUMORA_LANG:fr' },
  { content_type: 'text', title: 'Español', payload: 'RESUMORA_LANG:es' },
]);

const COPY = Object.freeze({
  en: {
    greeting: 'Welcome to Resumora’s automated assistant. I can help with CVs, cover letters, pricing and getting started. Choose English, Français or Español.',
    services: 'Resumora helps you create CVs and cover letters. Explore the service at https://resumora.net.',
    pricing: 'See the current plans and prices at https://resumora.net/pricing. I cannot confirm a charge or change a payment here.',
    start: 'Get started at https://resumora.net. For account help, visit https://resumora.net/account or email support@resumora.net.',
    account: 'For private account or billing help, visit https://resumora.net/account or email support@resumora.net. Do not send passwords, verification codes or card details here.',
    unknown: 'I’m Resumora’s automated assistant and cannot answer that reliably. Please email support@resumora.net or visit https://resumora.net for help.',
    publicHandoff: 'Please message this Page privately or contact support@resumora.net for help. Keep account details and personal information out of public comments.',
  },
  fr: {
    greeting: 'Bienvenue. Je suis l’assistant automatisé de Resumora. Je peux vous orienter sur les CV, lettres de motivation, tarifs et premiers pas. Choisissez English, Français ou Español.',
    services: 'Resumora vous aide à créer des CV et des lettres de motivation. Découvrez le service sur https://resumora.net.',
    pricing: 'Consultez les offres et tarifs actuels sur https://resumora.net/pricing. Je ne peux pas confirmer un débit ni modifier un paiement ici.',
    start: 'Commencez sur https://resumora.net. Pour votre compte, consultez https://resumora.net/account ou écrivez à support@resumora.net.',
    account: 'Pour une aide privée sur votre compte ou la facturation, consultez https://resumora.net/account ou écrivez à support@resumora.net. N’envoyez ici ni mot de passe, ni code de vérification, ni données de carte.',
    unknown: 'Je suis l’assistant automatisé de Resumora et je ne peux pas répondre avec certitude. Écrivez à support@resumora.net ou consultez https://resumora.net.',
    publicHandoff: 'Contactez cette Page par message privé ou écrivez à support@resumora.net. Ne publiez pas de données personnelles ni de renseignements sur votre compte dans les commentaires.',
  },
  es: {
    greeting: 'Bienvenido. Soy el asistente automatizado de Resumora. Puedo orientarte sobre CV, cartas de presentación, precios y primeros pasos. Elige English, Français o Español.',
    services: 'Resumora te ayuda a crear CV y cartas de presentación. Descubre el servicio en https://resumora.net.',
    pricing: 'Consulta los planes y precios actuales en https://resumora.net/pricing. No puedo confirmar cargos ni modificar pagos aquí.',
    start: 'Empieza en https://resumora.net. Para ayuda con tu cuenta, visita https://resumora.net/account o escribe a support@resumora.net.',
    account: 'Para ayuda privada con tu cuenta o facturación, visita https://resumora.net/account o escribe a support@resumora.net. No envíes contraseñas, códigos de verificación ni datos de tarjeta aquí.',
    unknown: 'Soy el asistente automatizado de Resumora y no puedo responder con certeza. Escribe a support@resumora.net o visita https://resumora.net para obtener ayuda.',
    publicHandoff: 'Envía un mensaje privado a esta Página o escribe a support@resumora.net. No publiques información personal ni datos de tu cuenta en los comentarios.',
  },
});

function normalize(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function languageAction(payload) {
  const match = /^RESUMORA_LANG:(en|fr|es)$/.exec(String(payload || ''));
  return match ? match[1] : null;
}

function chooseLanguage({ text = '', explicitLanguage, savedLanguage } = {}) {
  if (LANGUAGES.has(explicitLanguage)) return explicitLanguage;
  if (LANGUAGES.has(savedLanguage)) return savedLanguage;
  const value = normalize(text);
  const french = /\b(bonjour|salut|merci|francais|combien|tarifs?|prix|quels?|quelles?|vos|proposez|motivation|commencer|compte)\b/.test(value);
  const spanish = /\b(hola|gracias|espanol|cuanto|precios?|presentacion|como|que|servicios|ofrecen|empiezo|empezar|cuenta|curriculum)\b/.test(value);
  // Ambiguous input keeps the default and offers explicit language buttons.
  return french === spanish ? 'en' : french ? 'fr' : 'es';
}

function resolveFacebookFaq({ text = '', channel = 'messenger', explicitLanguage, savedLanguage } = {}) {
  const language = chooseLanguage({ text, explicitLanguage, savedLanguage });
  const value = normalize(text);
  const sensitive = /\b(account|compte|cuenta|password|passe|contrasena|login|connexion|billing|factur\w*|refund|rembours\w*|reembolso|payment|paiement|pago|charge|cancel\w*|annul\w*|subscription|abonnement|suscrip\w*|privacy|confidential\w*|datos|gdpr|rgpd|human|humain|humano|agent)\b/.test(value)
    || /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(text)
    || /(?:\d[\s()+-]*){7,}/.test(text);
  let intent = 'unknown';
  if (sensitive) intent = 'account';
  else if (explicitLanguage || /^(hi|hello|hey|bonjour|salut|hola|bonjour !|hola !)[!?.\s]*$/.test(value.trim())) intent = 'greeting';
  else if (/\b(price|prices|pricing|cost|costs|plans?|tarifs?|prix|combien|precios?|cuanto|cuesta)\b/.test(value)) intent = 'pricing';
  else if (/\b(start|begin|started|commencer|debuter|empiezo|empezar|comenzar)\b/.test(value)) intent = 'start';
  else if (/\b(cv|cvs|resume|resumes|curriculum|cover letter|cover letters|lettre de motivation|lettres de motivation|carta de presentacion|cartas de presentacion|services?|servicios)\b/.test(value)) intent = 'services';
  const handoff = intent === 'account' || intent === 'unknown';
  const clearQuestion = /[?¿]/.test(text) || /\b(how|what|where|when|why|which|can|could|would|is|are|do|does|quels?|quelles?|comment|pourquoi|ou|que|como|donde|cuando|help|aide|ayuda)\b/.test(value);
  const skip = channel === 'comment' && intent === 'unknown' && !clearQuestion;
  const publicSafe = channel === 'comment' && (handoff || intent === 'greeting');
  return {
    language,
    intent,
    handoff,
    skip,
    text: COPY[language][publicSafe ? 'publicHandoff' : intent],
    quickReplies: channel === 'messenger' ? LANGUAGE_BUTTONS.map((item) => ({ ...item })) : [],
  };
}

module.exports = { LINKS, COPY, LANGUAGE_BUTTONS, languageAction, chooseLanguage, resolveFacebookFaq };
