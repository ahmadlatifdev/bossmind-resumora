#!/usr/bin/env node
/**
 * Offline generator + validator for Resumora.net Google Ads negative keywords.
 * Produces 5,000 unique EN, 5,000 unique FR (Canadian French) and 5,000 unique ES
 * phrases (15,000 total) with classification, priority, risk and match type.
 * No network calls, no Google Ads changes, no fabricated performance metrics.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = 'docs/campaigns/google-ads-negatives';
const IMPORT_DIR = join(OUT_DIR, 'import');

const POSITIVE_KEYWORDS = [
  'resumora', 'resumora.net',
  'ai resume tailor', 'tailor resume to job description', 'ats resume checker',
  'resume tailoring tool', 'resume optimization service',
  'adapter cv offre emploi', 'cv ats ia', 'optimiser cv offre emploi', 'logiciel cv ats',
  'adaptar curriculum oferta empleo', 'optimizar curriculum oferta empleo', 'herramienta cv ats',
];

const CATEGORIES = [
  { id: 'free_resume_builders', label: 'Completely free resume builders', group: 'free_tool', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'free_tool', reason: 'Free/no-cost resume builder intent; Resumora is a paid service.' },
  { id: 'free_resume_templates', label: 'Free downloadable resume templates', group: 'free_tool', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'download_template', reason: 'Free downloadable template intent; does not require paid tailoring.' },
  { id: 'free_cv_generators', label: 'Free CV generators without payment', group: 'free_tool', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'free_tool', reason: 'No-payment CV generator intent; Resumora requires checkout.' },
  { id: 'free_word_templates', label: 'Free Microsoft Word resume templates', group: 'free_tool', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'template_download', reason: 'Free Word template download intent.' },
  { id: 'free_pdf_downloads', label: 'Free PDF resume downloads', group: 'free_tool', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'pdf_download', reason: 'Free PDF download intent rather than paid tailored resume.' },
  { id: 'free_resume_checking', label: 'Free resume checking services', group: 'free_tool', priority: 'MEDIUM', risk: 'Low', match: 'Phrase', intent: 'free_checking', reason: 'Free resume review/check intent; may need search-term evidence.' },
  { id: 'free_ats_scanning', label: 'Free ATS scanning tools', group: 'free_tool', priority: 'MEDIUM', risk: 'Low', match: 'Phrase', intent: 'free_ats_scan', reason: 'Free ATS scan/score intent; protect paid tailoring positives.' },
  { id: 'free_open_source_resume_software', label: 'Free open-source resume software', group: 'free_tool', priority: 'MEDIUM', risk: 'Low', match: 'Phrase', intent: 'open_source', reason: 'Open-source/self-hosted/gratis software intent.' },
  { id: 'pirated_cracked_software', label: 'Pirated and cracked software searches', group: 'piracy', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'piracy', reason: 'Piracy/cracked software intent; no legitimate purchase.' },
  { id: 'unauthorized_premium_access', label: 'Unauthorized premium account access', group: 'piracy', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'unauthorized_access', reason: 'Unauthorized premium access/bypass intent.' },
  { id: 'resume_writing_jobs', label: 'Resume-writing employment vacancies', group: 'jobs', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'employment_vacancy', reason: 'Job vacancy intent, not a resume product purchase.' },
  { id: 'resume_writing_freelance_jobs', label: 'Resume-writing freelance employment', group: 'jobs', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'freelance_vacancy', reason: 'Freelance/gig employment intent, not a Resumora buyer.' },
  { id: 'unrelated_recruitment_software', label: 'Unrelated recruitment software', group: 'recruitment_software', priority: 'MEDIUM', risk: 'Medium', match: 'Phrase', intent: 'recruiter_software', reason: 'Recruiter/HR/agency software intent; not a candidate resume purchase.' },
  { id: 'employer_recruitment_systems', label: 'Employer-side recruitment systems', group: 'recruitment_software', priority: 'MEDIUM', risk: 'Medium', match: 'Phrase', intent: 'employer_ats', reason: 'Employer-side ATS/recruitment platform intent.' },
  { id: 'unrelated_academic_assignments', label: 'Unrelated academic assignments', group: 'academic_assignment', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'academic_assignment', reason: 'Academic assignment/homework intent, not a paying buyer.' },
  { id: 'unrelated_resume_courses', label: 'Unrelated resume-writing courses', group: 'courses', priority: 'MEDIUM', risk: 'Low', match: 'Phrase', intent: 'course_education', reason: 'Course/lesson/training intent; may need evidence before exclusion.' },
  { id: 'irrelevant_cv_ats_meanings', label: 'Irrelevant meanings of CV and ATS', group: 'meanings', priority: 'REVIEW', risk: 'Medium', match: 'Exact', intent: 'irrelevant_acronym', reason: 'Ambiguous acronym/engineering/medical meaning; review to avoid blocking CV/ATS buyers.' },
  { id: 'unrelated_software_downloads', label: 'Unrelated software downloads', group: 'software_download', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'software_download', reason: 'Unrelated software download intent.' },
  { id: 'irrelevant_educational_searches', label: 'Irrelevant educational searches', group: 'education', priority: 'HIGH', risk: 'Low', match: 'Phrase', intent: 'educational_search', reason: 'Lesson-plan/worksheet/exam/teacher intent.' },
  { id: 'other_non_commercial', label: 'Other clearly non-commercial searches', group: 'other', priority: 'REVIEW', risk: 'Medium', match: 'Phrase', intent: 'non_commercial_info', reason: 'Informational/non-commercial intent; review against search terms before applying.' },
];

const DATA = {
  EN: {
    mods: {
      free_tool: ["canada","toronto","montreal","vancouver","calgary","ottawa","edmonton","winnipeg","halifax","mississauga","brampton","surrey","quebec","ontario","british columbia","alberta","2024","2025","2026","online","no credit card","no sign up","without login","without payment","no email","no account","instant download","download","for students","for beginners","for job seekers","for newcomers","for immigrants","for graduates","for professionals","for canadians","reddit","review","app","website","mobile","android","pdf","word","google docs","printable"],
      jobs: ["canada","toronto","montreal","vancouver","calgary","ottawa","edmonton","winnipeg","halifax","remote","work from home","from home","part time","full time","entry level","no experience","online","2025","2026","hiring","indeed","linkedin","freelance","contract","urgent","immediate","near me","usa","uk"],
      piracy: ["free download","full version","cracked","full crack","serial key","license key","activation key","premium unlocked","pro version","no survey","for pc","for mac","windows","android","ios","reddit","torrent","2025","2026","canada","download free","free full version","without survey","mod apk","premium mod","unlocked","hack","patched","portable","offline installer"],
      academic: ["canada","toronto","montreal","vancouver","university","college","high school","undergraduate","graduate","masters","phd","assignment","essay","thesis","2025","2026","online","help","pdf","sample","example","answer","solution","worksheet","rubric","quiz","lesson plan","coursework","homework","exam"],
      courses: ["canada","toronto","montreal","vancouver","online","free","certification","certificate","beginner","advanced","2025","2026","university","college","bootcamp","masterclass","webinar","workshop","lesson","module","syllabus","curriculum","udemy","coursera","youtube","pdf","review","for beginners","for students","professional"],
      recruitment_software: ["canada","toronto","montreal","vancouver","online","free trial","pricing","price","demo","reviews","comparison","enterprise","small business","for agencies","for hr","for recruiters","for staffing","cloud","saas","best","top","2025","2026","g2","capterra","vendor","platform","system","tools","solution","management","automation","crm"],
      software_download: ["free download","for pc","for windows","for mac","android","ios","cracked","full version","serial key","license key","activation key","2025","2026","canada","reddit","torrent","no survey","offline installer","portable","latest version","windows 11","windows 10","64 bit","setup","installer","download free","free full version","premium","pro version"],
      academic_assignment: ["canada","toronto","montreal","vancouver","university","college","high school","undergraduate","graduate","masters","phd","2025","2026","online","help","pdf","sample","example","answer","solution","coursework","homework","exam","study help","tutor"],
      education: ["canada","toronto","montreal","vancouver","university","college","high school","teacher","classroom","printable","pdf","worksheet","rubric","quiz","exam","answer key","lesson","activity","2025","2026","online","sample","template","study","syllabus","course","powerpoint"],
      meanings: ["meaning","definition","full form","acronym","explained","what does it mean","wikipedia","pdf","canada","symbol","diagram","working principle","types","vs","guide","overview"],
      other: ["canada","toronto","montreal","vancouver","for beginners","for students","for job seekers","2025","2026","online","reddit","tips","guide","examples","free","pdf","template word","advice","checklist","blog","video","youtube","forum","meaning","definition","sample","pdf download","in canada","for canadians"],
    },
    categories: {
      free_resume_builders: ["free resume builder","free resume maker","free resume creator","free resume generator","free online resume builder","free resume builder online","free resume creator online","free cv builder","free cv maker","free cv generator","free resume builder no cost","free resume builder without payment","free resume builder no sign up","free resume builder without signup","free resume builder no login","free resume builder no credit card","free resume app","free resume website","free resume software","best free resume builder","free resume builder download","free resume builder pdf","free resume builder word","free resume builder google docs","free resume maker no watermark","free resume maker instant download","free resume builder no email","free resume builder no account","free resume builder reddit","free resume builder reviews","free resume builder for students","free resume builder for beginners","free resume builder for freshers","free resume builder for experienced","free resume creator without subscription","free resume maker without watermark","free resume builder mobile","free resume creator app","free resume maker website","construct a resume free","create resume free online"],
      free_resume_templates: ["free resume template","free resume templates","resume template free download","free downloadable resume template","free editable resume template","free printable resume template","resume template download","download resume template free","free resume samples","free cv template","free cv templates","cv template free download","free contemporary resume template","free professional resume template","free modern resume template","free simple resume template","free blank resume template","free resume format","resume format free download","free resume outline","free resume template pdf","free resume template word","free resume template google docs","free resume templates for word","free resume templates pdf","free resume layouts","free resume designs","downloadable resume templates free","free resume template pack","free cv template download","free cv format","free cv samples","free resume sample pdf","free resume template canada"],
      free_cv_generators: ["free cv generator without payment","free cv builder no payment","free cv generator no credit card","free cv creator without subscription","free cv generator no watermark","free cv generator no signup","free cv generator without login","free cv generator instant download","free cv generator no email","free cv generator without account","free cv maker no payment","free online cv maker","free online cv creator","free cv generator app","free cv generator website","free cv generator review","free cv generator for students","free cv generator for beginners","free cv generator for freshers","free cv generator for professionals","free cv generator no cost","free cv creator no cost","free cv creator unlimited","free cv generator unlimited","free cv builder unlimited","free cv generator forever","free cv maker forever","create cv online free no payment","make cv online free no payment","free cv builder without watermark","free cv maker without watermark","free cv generator without signup","free cv generator no account","free cv creator no login","free cv generator no card"],
      free_word_templates: ["free microsoft word resume template","free word resume template","microsoft word resume template free","word resume template free download","free ms word resume template","resume template for word free","free word cv template","cv template for word free","free word document resume template","microsoft word cv template free","free word resume format","word resume format free download","free resume template word document","download free word resume template","free word resume template for students","free word resume template canada","free word resume template 2025","free word resume template 2026","free word cv template download","free word cv format","free ms word cv template","downloadable word resume template","free word resume builder template","free editable word resume template","free word resume sample","free word resume outline","free word resume layout","free microsoft word cv template","free resume template for ms word","free word resume template pack"],
      free_pdf_downloads: ["free pdf resume download","download resume pdf free","free resume pdf","free resume pdf download","resume pdf free download","free downloadable resume pdf","free resume pdf template","free cv pdf download","cv pdf free download","download cv pdf free","free resume pdf format","resume format pdf free download","free printable resume pdf","free resume pdf file","resume pdf download free","free resume pdf sample","free cv pdf template","download cv pdf free canada","free resume pdf download canada","free pdf resume format for freshers","free pdf resume sample for students","free resume pdf file download","free downloadable cv pdf","free editable resume pdf","free resume pdf generator","free pdf cv maker","download free cv pdf format","free resume template pdf download","free cv format pdf download","free resume pdf for job seekers"],
      free_resume_checking: ["free resume review","free resume check","free resume checker","free resume analysis","free resume critique","resume review free","resume check free","resume checker free","free cv review","free cv check","free cv checker","free resume evaluation","free resume score","free resume feedback","free resume scan review","free resume reviewer","free professional resume review","free resume review online","free resume review for students","free resume review canada","free resume critique online","free resume checking tool","free resume checking service","free cv checking service","free cv review online","free resume feedback online","free resume assessment","free resume diagnostic","free resume audit","free resume grader","free cv review canada","free resume review reddit","free resume check reddit","free resume score checker","free resume critique canada","free cv analysis online","free resume review for freshers","free resume review for beginners"],
      free_ats_scanning: ["free ats scan","free ats scanner","free ats checker","free ats resume scanner","free ats resume checker","ats resume scan free","ats checker free","ats score free","free ats score","free ats resume score","free ats test","free ats resume test","free ats analysis","free ats optimization","free ats optimizer","free ats compatible resume checker","free ats keyword checker","free ats keyword scanner","free ats resume review","free ats matching tool","free ats tool","free ats resume analyzer","free ats checker online","free ats scan canada","free ats scanner online","free ats score checker","free ats resume optimizer","free ats keyword optimizer","free ats resume scoring","free ats compatibility checker","free ats keyword test","free ats resume grader","free ats scan tool","free ats checker tool","free ats analyzer","free ats resume test online","free ats resume checker canada","free ats check tool"],
      free_open_source_resume_software: ["open source resume builder","free open source resume builder","open source resume software","open source cv builder","open source resume maker","open source resume generator","github resume builder","github resume maker","github cv builder","open source resume template","free open source cv maker","linux resume builder","ubuntu resume builder","self hosted resume builder","open source resume editor","json resume builder","json resume generator","latex resume template free","overleaf resume template free","open source cv template","free open source resume software","free open source resume generator","free open source cv generator","free open source resume editor","open source resume creator","open source cv maker","self hosted cv builder","self hosted resume generator","linux cv builder","ubuntu cv builder","json resume template","json resume creator","latex cv template free","overleaf cv template free","github resume template","github cv template","free latex resume template","free json resume builder","resume builder for linux","resume builder on github"],
      pirated_cracked_software: ["resume builder crack","resume builder cracked","resume builder free download full version","resume maker crack","resume software crack","cv builder crack","cv maker crack","resume app cracked","resume builder serial key","resume builder license key free","resume builder activation key","resume builder keygen","resume builder torrent","resume builder pirate","resume builder mod apk","resume builder premium apk","resume maker full version free","resume builder patch","resume builder hacked","crack resume builder download","free crack resume software","resume builder license crack","cv builder cracked","cv builder serial key","cv builder license key free","cv builder activation key","cv builder keygen","cv builder torrent","cv builder mod apk","cv builder premium apk","resume creator crack","resume creator cracked","resume maker serial key","resume maker license key free","resume maker activation key","resume maker keygen","resume maker torrent","resume creator mod apk","resume creator premium apk","resume software cracked version"],
      unauthorized_premium_access: ["resume builder premium account free","resume builder premium login","resume builder pro account free","resume builder premium unlocked apk","resume builder shared account","resume builder account generator","resume builder premium free trial hack","resume builder free premium features hack","resume builder hacked account","resume builder cracked account","resume builder coupon generator","resume builder license generator","resume builder fake license key","resume builder bypass payment","resume builder premium bypass","resume builder free pro apk","resume maker premium unlocked","cv builder premium account free","resume builder mod unlocked","resume builder premium hack","resume builder pro unlocked","resume builder free pro account","cv builder pro account free","cv builder premium unlocked apk","cv builder hacked account","cv builder cracked account","cv builder license generator","cv builder fake license key","cv builder bypass payment","cv builder premium bypass","resume creator pro account free","resume creator premium unlocked","resume maker pro account free","resume maker premium account free","resume maker premium bypass","resume builder free lifetime account","resumebuilder premium account free","resume builder unlimited premium free"],
      resume_writing_jobs: ["resume writing jobs","resume writer jobs","resume writing employment","resume writing careers","resume writer career","resume writing vacancies","resume writing job openings","resume writer positions","resume writing work from home","resume writing jobs remote","resume writer hiring","resume writing job opportunities","resume writing jobs no experience","resume writing jobs online","resume writing job application","resume writer job description","resume writing hiring","resume writing recruiter jobs","resume writing coordinator jobs","resume writing specialist jobs","resume writer vacancy","resume writer job opening","resume writer remote jobs","resume writer work from home","resume writing jobs part time","resume writing jobs full time","resume writing jobs entry level","resume writing jobs near me","resume writing jobs canada","resume writer jobs canada","resume writing jobs toronto","resume writing jobs montreal","resume writing jobs vancouver","resume writing careers remote","resume writing employment online","resume writing job hiring","resume writing positions available","resume writer employment","resume writing career opportunities","resume writing jobs hiring now"],
      resume_writing_freelance_jobs: ["resume writing freelance jobs","freelance resume writer jobs","freelance resume writing gigs","resume writer freelance","resume writing freelance opportunities","resume writing gig","resume writer gigs","freelance cv writer jobs","freelance resume writing work","resume writing freelance contract","resume writing freelance remote","resume writer freelance rates","resume writing freelance projects","resume writer for hire","hire resume writer","freelance resume editor jobs","resume writer freelancer","resume writing freelancing","freelance resume writing jobs online","freelance resume writing jobs remote","freelance resume writing jobs canada","freelance cv writing jobs","freelance cv writer","cv writer freelance","resume writing gig online","resume writing gig remote","resume writer contract work","freelance resume creator jobs","resume writer freelance job","resume writing freelance work from home","resume writing freelance job opening","resume writer freelance canada","resume writer freelance contract","resume writing freelance gig","freelance resume writing opportunity","hire freelance resume writer","find resume writer freelance","resume writer for hire canada","resume writing freelance pay","resume writer freelance job"],
      unrelated_recruitment_software: ["recruitment software","recruiting software","recruitment management software","staffing software","talent acquisition software","hiring software","candidate sourcing software","recruitment crm software","recruitment platform software","job board software","hr recruitment software","recruitment automation software","recruiting crm","staffing agency software","talent management software","sourcing software for recruiters","recruitment software for agencies","recruitment software free trial","recruitment software pricing","recruitment software demo","applicant sourcing software","recruiter software","recruitment crm platform","staffing agency platform","talent sourcing tool","hiring management software","applicant management software","recruitment software for hr","recruitment software for staffing","recruitment software vendor","recruitment software comparison","recruitment software reviews","recruitment software g2","recruitment software capterra","recruitment software enterprise","recruitment software small business","recruitment software canada","staffing software canada","recruiting software canada","talent acquisition platform canada"],
      employer_recruitment_systems: ["applicant tracking system","applicant tracking system software","ats applicant tracking system","ats recruiting software","employer ats system","hr applicant tracking","recruitment ats software","ats for employers","ats for recruiters","recruiter applicant tracking system","enterprise applicant tracking system","ats system for hr","candidate tracking system","hiring management system","talent acquisition platform","recruitment tracking system","ats recruitment platform","hr hiring system","employee recruitment system","corporate recruitment software","ats software for employers","ats platform for recruiters","applicant tracking system for employers","applicant tracking system for recruiters","applicant tracking system enterprise","applicant tracking system small business","applicant tracking system pricing","applicant tracking system demo","applicant tracking system reviews","applicant tracking system comparison","candidate management system","candidate sourcing platform","recruitment crm system","ats system enterprise","ats system pricing","ats system demo","ats system reviews","ats system canada","employer hiring platform","recruiter hiring platform"],
      unrelated_academic_assignments: ["resume writing assignment","resume writing assignment help","write my resume assignment","resume assignment pdf","resume writing homework","resume homework help","resume essay assignment","curriculum vitae assignment","cv writing assignment","cv assignment help","resume writing essay","resume writing paper","resume writing thesis","resume writing research paper","resume writing dissertation","resume writing coursework","resume writing exam","assignment on resume writing","resume writing class assignment","resume writing project pdf","resume writing academic paper","resume writing college assignment","resume writing university assignment","resume writing school assignment","resume assignment help online","resume assignment sample","resume assignment example","resume assignment answer","resume assignment solution","resume writing essay pdf","cv essay assignment","cv homework help","cv coursework help","cv research paper","cv thesis","resume writing homework help","resume writing essay help","resume writing paper help","resume assignment canada","cv assignment pdf"],
      unrelated_resume_courses: ["resume writing course","resume writing courses","free resume writing course","resume writing course online","resume writing training","resume writing class","resume writing workshop","resume writing certification","resume writing tutorial","resume writing lesson","resume writing masterclass","resume writing bootcamp","resume writing program","cv writing course","cv writing class","cv writing training","resume writing degree","resume writing curriculum","resume writing webinar","resume writing seminar","resume writing coaching course","resume writing course canada","resume writing course online free","resume writing certification online","resume writing class online","resume writing workshop online","resume writing training online","resume writing masterclass online","cv writing course online","cv writing course free","cv writing training online","cv writing class online","cv writing certification","cv writing workshop","cv writing tutorial","resume writing course udemy","resume writing course coursera","resume writing lesson plan","resume writing online course","cv writing online course"],
      irrelevant_cv_ats_meanings: ["ats meaning","ats definition","ats acronym","ats full form","what does ats stand for","ats meaning engineering","ats transfer switch","ats automatic transfer switch","ats automated transfer switch","ats traffic system","ats air traffic system","ats automated transit system","cv control valve","cv coefficient of variation","cv constant voltage","cv check valve","cv cardiovascular","cv joint","cv boot","cv axle","ats electrical meaning","ats engineering meaning","ats medical meaning","ats technical meaning","ats symbol meaning","ats diagram","cv medical meaning","cv electrical meaning","cv technical meaning","cv automotive meaning","cv symbol meaning","cv diagram","cv working principle","ats working principle","ats types","cv types","ats vs","cv vs","ats explained","cv explained"],
      unrelated_software_downloads: ["antivirus software download","driver software download","windows software download","office software download","photo editing software download","video editing software download","game software download","accounting software download","crm software download","browser software download","pdf software download","free software download","software download for pc","software download windows 11","software download mac","software download android","software download apk","download software full version","software installer download","open source software download","antivirus software free download","driver software free download","windows software free download","office software free download","photo editing software free download","video editing software free download","game software free download","accounting software free download","crm software free download","browser software free download","pdf software free download","software download for windows","software download for mac","software download for android","software download for linux","download software for pc","download software windows 11","download software android","download software apk","latest software download"],
      irrelevant_educational_searches: ["resume writing lesson plan","resume writing worksheet","resume writing rubric","resume writing lesson","resume writing activity","resume writing quiz","resume writing test questions","resume writing exam questions","resume writing syllabus","resume writing curriculum","resume writing course outline","resume writing textbook","resume writing book pdf","resume writing class activities","resume lesson plan high school","resume lesson plan college","resume worksheet pdf","resume rubric","resume writing ppt","resume writing powerpoint","resume writing lesson plan pdf","resume writing worksheet pdf","resume writing rubric pdf","resume writing quiz pdf","resume writing exam pdf","resume writing syllabus pdf","resume writing curriculum pdf","resume writing textbook pdf","resume writing book free","resume teaching resources","resume lesson plan canada","resume worksheet canada","cv lesson plan","cv worksheet","cv rubric","cv quiz","cv exam questions","cv syllabus","cv textbook","cv powerpoint"],
      other_non_commercial: ["how to write a resume for free","resume writing tips","resume tips","resume advice","resume help free","resume examples","resume sample","resume format examples","resume writing guide","resume writing checklist","resume meaning","resume definition","resume synonym","resume plural","what is a resume","resume writing volunteer","resume writing contest","resume writing scholarship","resume writing community","resume writing forum","resume writing reddit","resume writing blog","resume writing article","resume writing news","resume writing video","resume writing youtube","resume writing sample pdf","resume writing tips free","resume help tips","resume guide free","free resume advice","resume advice free","resume writing tips for beginners","resume writing tips for students","resume writing tips canada","resume writing blog canada","resume writing forum canada","resume examples free","resume sample free","resume help forum","resume help reddit"],
    },
  },
  FR: {
    mods: {
      free_tool: ["canada","toronto","montréal","vancouver","calgary","ottawa","edmonton","winnipeg","halifax","mississauga","brampton","sherbrooke","laval","gatineau","québec","ontario","colombie-britannique","alberta","2024","2025","2026","en ligne","sans carte de crédit","sans inscription","sans se connecter","sans paiement","sans email","sans compte","téléchargement instantané","télécharger","pour étudiants","pour débutants","pour chercheurs d'emploi","pour nouveaux arrivants","pour immigrants","pour diplômés","pour professionnels","pour canadiens","reddit","avis","application","site web","mobile","android","pdf","word","google docs","imprimable"],
      jobs: ["canada","toronto","montréal","vancouver","calgary","ottawa","edmonton","winnipeg","halifax","à distance","télétravail","de chez soi","temps partiel","temps plein","débutant","sans expérience","en ligne","2025","2026","recrutement","indeed","linkedin","freelance","contrat","urgent","immédiat","près de chez moi","france","belgique"],
      piracy: ["téléchargement gratuit","version complète","cracké","crack complet","clé de série","clé de licence","clé d'activation","premium débloqué","version pro","sans sondage","pour pc","pour mac","windows","android","ios","reddit","torrent","2025","2026","canada","télécharger gratuit","version complète gratuite","sans enquête","mod apk","premium mod","débloqué","pirate","patché","portable","installateur hors ligne"],
      academic: ["canada","toronto","montréal","vancouver","université","collège","lycée","licence","master","doctorat","devoir","essai","thèse","2025","2026","en ligne","aide","pdf","exemple","corrigé","solution","fiche","grille","quiz","plan de cours","examen","mémoire","dissertation","rapport"],
      courses: ["canada","toronto","montréal","vancouver","en ligne","gratuit","certification","certificat","débutant","avancé","2025","2026","université","collège","bootcamp","masterclass","webinaire","atelier","leçon","module","syllabus","programme","udemy","coursera","youtube","pdf","avis","pour débutants","pour étudiants","professionnel"],
      recruitment_software: ["canada","toronto","montréal","vancouver","en ligne","essai gratuit","prix","tarif","démo","avis","comparaison","entreprise","petite entreprise","pour agences","pour rh","pour recruteurs","pour staffing","cloud","saas","meilleur","top","2025","2026","g2","capterra","éditeur","plateforme","système","outils","solution","gestion","automatisation","crm"],
      software_download: ["téléchargement gratuit","pour pc","pour windows","pour mac","android","ios","cracké","version complète","clé de série","clé de licence","clé d'activation","2025","2026","canada","reddit","torrent","sans sondage","installateur hors ligne","portable","dernière version","windows 11","windows 10","64 bits","installation","télécharger gratuit","version complète gratuite","premium","version pro"],
      academic_assignment: ["canada","toronto","montréal","vancouver","université","collège","lycée","licence","master","doctorat","2025","2026","en ligne","aide","pdf","exemple","corrigé","solution","travail pratique","devoir","examen","aide aux devoirs","tuteur"],
      education: ["canada","toronto","montréal","vancouver","université","collège","lycée","enseignant","classe","imprimable","pdf","fiche","grille","quiz","examen","corrigé","leçon","activité","2025","2026","en ligne","exemple","modèle","étude","syllabus","cours","powerpoint"],
      meanings: ["signification","définition","forme complète","acronyme","explication","que signifie","wikipédia","pdf","canada","symbole","schéma","principe de fonctionnement","types","vs","guide","aperçu"],
      other: ["canada","toronto","montréal","vancouver","pour débutants","pour étudiants","pour chercheurs d'emploi","2025","2026","en ligne","reddit","conseils","guide","exemples","gratuit","pdf","modèle word","astuces","liste de contrôle","blog","vidéo","youtube","forum","signification","définition","échantillon","téléchargement pdf","au canada","pour canadiens"],
    },
    categories: {
      free_resume_builders: ["créateur de cv gratuit","créateur cv gratuit","constructeur de cv gratuit","générateur de cv gratuit","générateur cv gratuit","créateur de cv en ligne gratuit","constructeur cv en ligne gratuit","créateur de cv sans frais","créateur cv gratuit sans inscription","créateur de cv gratuit sans carte de crédit","créateur cv gratuit sans compte","application cv gratuite","logiciel cv gratuit","meilleur créateur de cv gratuit","créateur de cv gratuit téléchargement","créateur de cv gratuit pdf","créateur de cv gratuit word","créateur de cv gratuit google docs","créateur de cv gratuit sans filigrane","créateur de cv gratuit sans email","créateur de cv gratuit reddit","avis créateur de cv gratuit","fabriquer un cv gratuit","faire un cv gratuit","créer un cv gratuitement","cv gratuit à imprimer","constructeur cv sans abonnement","créateur cv gratuit pour étudiants","créateur cv gratuit pour débutants","créateur cv gratuit pour nouveaux arrivants","créateur cv gratuit canada","créateur cv gratuit montréal","créateur cv gratuit toronto","créateur cv gratuit vancouver","créateur cv gratuit en ligne sans paiement","créer cv gratuit sans inscription","générateur cv gratuit sans paiement","constructeur cv gratuit sans abonnement","créateur cv gratuit mobile","créateur cv gratuit site web"],
      free_resume_templates: ["modèle de cv gratuit","modèles de cv gratuits","modèle cv gratuit téléchargement","télécharger modèle de cv gratuit","modèle cv gratuit à remplir","exemple de cv gratuit","modèle cv simple gratuit","modèle cv professionnel gratuit","modèle cv moderne gratuit","modèle cv vierge gratuit","format cv gratuit","modèle de cv word gratuit","modèle cv pdf gratuit","modèle cv google docs gratuit","cv modèle gratuit sans inscription","modèle cv gratuit canada","modèle cv gratuit à télécharger","modèles cv gratuits canada","modèle cv contemporain gratuit","modèle cv classique gratuit","modèle cv créatif gratuit","modèle cv étudiant gratuit","modèle cv débutant gratuit","modèle cv imprimable gratuit","télécharger cv vierge gratuit","exemples de cv gratuits","modèle cv gratuit sans filigrane","modèle cv gratuit sans compte","modèle cv gratuit 2025","modèle cv gratuit 2026","cv gratuit modèle word","cv gratuit modèle pdf","modèle cv gratuit en ligne","télécharger modèle cv pdf gratuit","modèle cv gratuit pour étudiant","modèle cv gratuit pour débutant","modèle cv gratuit pour professionnel","modèle cv gratuit pour immigrant","modèle cv gratuit pour nouveau arrivant","modèle cv gratuit québec"],
      free_cv_generators: ["générateur de cv gratuit sans paiement","créateur de cv gratuit sans abonnement","générateur cv en ligne sans carte de crédit","générateur cv gratuit sans inscription","générateur cv gratuit sans filigrane","générateur cv gratuit sans email","générateur cv gratuit sans compte","générateur cv gratuit téléchargement instantané","créateur cv gratuit illimité","créateur cv en ligne sans payer","générateur de cv sans frais","générateur cv gratuit pour toujours","application générateur cv gratuit","site générateur cv gratuit","avis générateur cv gratuit","générateur cv gratuit reddit","créer cv en ligne gratuit sans abonnement","créateur cv en ligne sans inscription","générateur cv en ligne sans compte","générateur cv sans filigrane","générateur cv sans email","générateur cv sans carte de crédit","générateur cv sans abonnement","générateur cv gratuit illimité","générateur cv gratuit mobile","générateur cv gratuit canada","générateur cv gratuit montréal","générateur cv gratuit toronto","générateur cv gratuit vancouver","créateur cv sans frais en ligne","créateur cv sans abonnement","créateur cv sans payer","créateur cv sans carte de crédit","créateur cv sans compte","créateur cv sans email","créateur cv sans inscription","générateur cv gratuit étudiant","générateur cv gratuit débutant","générateur cv gratuit professionnel","générateur cv gratuit nouveau arrivant"],
      free_word_templates: ["modèle de cv word gratuit","modèle cv word gratuit","télécharger modèle cv word gratuit","modèle de cv microsoft word gratuit","modèle cv gratuit pour word","modèle cv word gratuit à remplir","document word cv gratuit","modèle cv word gratuit canada","modèle cv word gratuit 2025","modèle cv word gratuit 2026","modèle cv microsoft word gratuit","modèle cv ms word gratuit","télécharger modèle cv word","modèle cv word gratuit sans inscription","modèle cv word gratuit sans filigrane","modèle cv word gratuit simple","modèle cv word gratuit professionnel","modèle cv word gratuit moderne","modèle cv word gratuit étudiant","modèle cv word gratuit débutant","cv word gratuit modèle","cv word gratuit télécharger","cv gratuit format word","modèle cv gratuit document word","modèle cv gratuit fichier word","modèle cv gratuit word doc","modèle cv gratuit word en ligne","modèle cv gratuit word pdf","modèle cv gratuit word imprimable","modèle cv gratuit word québec","modèle cv gratuit word montréal","modèle cv gratuit word toronto","modèle cv gratuit word vancouver","modèle cv gratuit word ontario","modèle cv gratuit word alberta","modèle cv gratuit word colombie-britannique","télécharger cv word gratuit","modèle cv gratuit pour ms word","modèle cv gratuit sous word","modèle cv word à télécharger gratuitement","modèle cv word gratuit pour étudiant"],
      free_pdf_downloads: ["cv pdf gratuit téléchargement","télécharger cv pdf gratuit","cv pdf gratuit","télécharger cv en pdf gratuit","modèle cv pdf gratuit à télécharger","cv gratuit format pdf","exemple cv pdf gratuit","fiche cv pdf gratuite","cv pdf gratuit canada","télécharger cv pdf gratuit canada","modèle cv pdf gratuit","modèle cv pdf gratuit télécharger","cv pdf gratuit sans inscription","cv pdf gratuit sans filigrane","cv pdf gratuit sans compte","cv pdf gratuit sans email","cv gratuit pdf à imprimer","exemple de cv pdf gratuit","cv pdf gratuit pour étudiant","cv pdf gratuit pour débutant","cv pdf gratuit pour professionnel","cv pdf gratuit pour immigrant","cv pdf gratuit pour nouveau arrivant","téléchargement cv pdf gratuit","télécharger un cv pdf gratuit","cv en pdf gratuit","cv format pdf gratuit","cv pdf gratuit montréal","cv pdf gratuit toronto","cv pdf gratuit vancouver","cv pdf gratuit québec","cv pdf gratuit ontario","cv pdf gratuit alberta","cv pdf gratuit 2025","cv pdf gratuit 2026","modèle cv gratuit pdf canada","cv pdf gratuit simple","cv pdf gratuit moderne","cv pdf gratuit professionnel","cv pdf gratuit imprimable"],
      free_resume_checking: ["analyse cv gratuite","analyse de cv gratuite","vérification cv gratuite","vérificateur cv gratuit","relecture cv gratuite","relecture de cv gratuite","évaluation cv gratuite","score cv gratuit","avis cv gratuit","audit cv gratuit","contrôle cv gratuit","diagnostic cv gratuit","vérifier cv gratuitement","faire vérifier cv gratuitement","analyse cv en ligne gratuite","analyse cv gratuit canada","vérification cv gratuit canada","relecture cv gratuit canada","évaluation cv gratuit canada","score cv gratuit canada","relecture cv gratuit en ligne","relecture cv gratuit pour étudiants","analyse cv gratuit pour étudiants","audit cv gratuit en ligne","diagnostic cv gratuit en ligne","vérificateur cv gratuit en ligne","contrôle cv gratuit en ligne","analyse de cv sans frais","vérification de cv sans frais","relecture de cv sans frais","évaluation de cv sans frais","analyse cv gratuite montréal","analyse cv gratuite toronto","analyse cv gratuite vancouver","analyse cv gratuite québec","analyse cv gratuite reddit","relecture cv gratuite reddit","score cv gratuit reddit","audit cv gratuit reddit","diagnostic cv gratuit reddit","avis cv gratuit reddit"],
      free_ats_scanning: ["scan ats gratuit","scanner ats gratuit","vérificateur ats gratuit","test ats gratuit","score ats gratuit","analyse ats gratuite","analyse cv ats gratuite","optimisation ats gratuite","outil ats gratuit","logiciel ats gratuit","vérifier cv ats gratuit","scanner cv ats gratuit","contrôle ats gratuit","diagnostic ats gratuit","scan ats gratuit canada","scanner ats gratuit canada","vérificateur ats gratuit canada","test ats gratuit canada","score ats gratuit canada","analyse ats gratuite canada","analyse cv ats gratuite canada","optimisation ats gratuite canada","outil ats gratuit canada","logiciel ats gratuit canada","scan ats gratuit en ligne","scanner ats gratuit en ligne","vérificateur ats gratuit en ligne","test ats gratuit en ligne","score ats gratuit en ligne","analyse ats gratuite en ligne","analyse cv ats gratuite en ligne","optimisation ats gratuite en ligne","outil ats gratuit en ligne","logiciel ats gratuit en ligne","scan ats gratuit montréal","scan ats gratuit toronto","scan ats gratuit vancouver","scan ats gratuit québec","scan ats gratuit reddit","vérificateur ats gratuit reddit","score ats gratuit reddit","analyse ats gratuite reddit"],
      free_open_source_resume_software: ["logiciel cv open source","créateur de cv open source","générateur de cv open source","constructeur cv open source","logiciel cv gratuit open source","créateur cv github","générateur cv github","modèle cv latex gratuit","modèle cv overleaf gratuit","éditeur cv open source","constructeur cv linux","constructeur cv ubuntu","json resume cv","logiciel cv open source canada","créateur cv open source canada","générateur cv open source canada","constructeur cv open source canada","logiciel cv gratuit open source canada","créateur cv github canada","générateur cv github canada","modèle cv latex gratuit canada","modèle cv overleaf gratuit canada","éditeur cv open source canada","constructeur cv linux canada","constructeur cv ubuntu canada","json resume cv canada","logiciel cv open source en ligne","créateur cv open source en ligne","générateur cv open source en ligne","constructeur cv open source en ligne","logiciel cv gratuit open source en ligne","créateur cv github en ligne","générateur cv github en ligne","modèle cv latex gratuit en ligne","modèle cv overleaf gratuit en ligne","éditeur cv open source en ligne","constructeur cv linux en ligne","constructeur cv ubuntu en ligne","json resume cv en ligne","cv open source gratuit","générateur cv libre"],
      pirated_cracked_software: ["crack logiciel cv","créateur cv crack","logiciel cv crack","générateur cv crack","créateur cv cracké","logiciel cv cracké","créateur cv gratuit version complète","générateur cv version complète gratuite","logiciel cv torrent","logiciel cv keygen","créateur cv clé de licence gratuite","créateur cv clé d'activation","créateur cv patch","créateur cv pirate","créateur cv mod apk","créateur cv premium apk","télécharger logiciel cv crack","crack logiciel cv canada","créateur cv crack canada","logiciel cv crack canada","générateur cv crack canada","créateur cv cracké canada","logiciel cv cracké canada","créateur cv gratuit version complète canada","générateur cv version complète gratuite canada","logiciel cv torrent canada","logiciel cv keygen canada","créateur cv clé de licence gratuite canada","créateur cv clé d'activation canada","créateur cv patch canada","créateur cv pirate canada","créateur cv mod apk canada","créateur cv premium apk canada","télécharger logiciel cv crack canada","crack logiciel cv en ligne","créateur cv crack en ligne","logiciel cv crack en ligne","générateur cv crack en ligne","créateur cv cracké en ligne","logiciel cv cracké en ligne"],
      unauthorized_premium_access: ["compte premium créateur cv gratuit","compte pro créateur cv gratuit","créateur cv premium gratuit","créateur cv premium débloqué","compte partagé créateur cv","générateur de compte créateur cv","créateur cv contourner paiement","créateur cv version premium gratuite","créateur cv apk premium","créateur cv licence gratuite","fausse clé de licence créateur cv","créateur cv premium bypass","compte cracké créateur cv","créateur cv mod premium","compte premium créateur cv gratuit canada","compte pro créateur cv gratuit canada","créateur cv premium gratuit canada","créateur cv premium débloqué canada","compte partagé créateur cv canada","générateur de compte créateur cv canada","créateur cv contourner paiement canada","créateur cv version premium gratuite canada","créateur cv apk premium canada","créateur cv licence gratuite canada","fausse clé de licence créateur cv canada","créateur cv premium bypass canada","compte cracké créateur cv canada","créateur cv mod premium canada","compte premium créateur cv en ligne","compte pro créateur cv en ligne","créateur cv premium gratuit en ligne","créateur cv premium débloqué en ligne","compte partagé créateur cv en ligne","générateur de compte créateur cv en ligne","créateur cv contourner paiement en ligne","créateur cv version premium gratuite en ligne","créateur cv apk premium en ligne","créateur cv licence gratuite en ligne","fausse clé de licence créateur cv en ligne","créateur cv premium bypass en ligne"],
      resume_writing_jobs: ["emploi rédaction de cv","emplois rédacteur de cv","offre d'emploi rédacteur cv","travail rédaction cv","carrière rédacteur de cv","poste rédacteur de cv","recrutement rédacteur cv","rédacteur cv recrutement","job rédacteur cv","emploi rédacteur cv à distance","emploi rédacteur cv télétravail","emploi rédacteur cv sans expérience","rédacteur de cv embauche","postes rédacteur de cv","rédaction de cv offres d'emploi","emploi rédaction de cv canada","emplois rédacteur de cv canada","offre d'emploi rédacteur cv canada","travail rédaction cv canada","carrière rédacteur de cv canada","poste rédacteur de cv canada","recrutement rédacteur cv canada","rédacteur cv recrutement canada","job rédacteur cv canada","emploi rédacteur cv à distance canada","emploi rédacteur cv télétravail canada","emploi rédacteur cv sans expérience canada","rédacteur de cv embauche canada","postes rédacteur de cv canada","rédaction de cv offres d'emploi canada","emploi rédaction de cv toronto","emploi rédaction de cv montréal","emploi rédaction de cv vancouver","emploi rédacteur cv toronto","emploi rédacteur cv montréal","emploi rédacteur cv vancouver","emploi rédaction cv en ligne","emploi rédacteur cv en ligne","recherche rédacteur cv","recrute rédacteur cv"],
      resume_writing_freelance_jobs: ["emploi freelance rédacteur cv","mission freelance rédacteur cv","freelance rédaction de cv","rédacteur cv freelance","missions rédacteur de cv","travail freelance rédaction cv","rédaction cv freelance à distance","rédacteur cv indépendant emploi","cherche rédacteur cv freelance","recruter rédacteur cv freelance","projet rédaction cv freelance","tarif rédacteur cv freelance","emploi freelance rédacteur cv canada","mission freelance rédacteur cv canada","freelance rédaction de cv canada","rédacteur cv freelance canada","missions rédacteur de cv canada","travail freelance rédaction cv canada","rédaction cv freelance à distance canada","rédacteur cv indépendant emploi canada","cherche rédacteur cv freelance canada","recruter rédacteur cv freelance canada","projet rédaction cv freelance canada","tarif rédacteur cv freelance canada","emploi freelance rédacteur cv en ligne","mission freelance rédacteur cv en ligne","freelance rédaction de cv en ligne","rédacteur cv freelance en ligne","missions rédacteur de cv en ligne","travail freelance rédaction cv en ligne","rédaction cv freelance à distance en ligne","rédacteur cv indépendant emploi en ligne","cherche rédacteur cv freelance en ligne","recruter rédacteur cv freelance en ligne","projet rédaction cv freelance en ligne","tarif rédacteur cv freelance en ligne","mission rédaction cv freelance","emploi rédaction cv indépendant","rédacteur cv indépendant","rédaction cv freelance","travail rédaction cv indépendant"],
      unrelated_recruitment_software: ["logiciel de recrutement","logiciel recrutement","logiciel gestion recrutement","logiciel de staffing","logiciel acquisition de talents","logiciel embauche","logiciel sourcing candidats","crm recrutement","plateforme de recrutement","logiciel site d'emploi","logiciel rh recrutement","automatisation recrutement","logiciel agence de placement","logiciel gestion des talents","logiciel recrutement essai gratuit","logiciel recrutement prix","démo logiciel recrutement","logiciel de recrutement canada","logiciel recrutement canada","logiciel gestion recrutement canada","logiciel de staffing canada","logiciel acquisition de talents canada","logiciel embauche canada","logiciel sourcing candidats canada","crm recrutement canada","plateforme de recrutement canada","logiciel site d'emploi canada","logiciel rh recrutement canada","automatisation recrutement canada","logiciel agence de placement canada","logiciel gestion des talents canada","logiciel recrutement essai gratuit canada","logiciel recrutement prix canada","démo logiciel recrutement canada","logiciel de recrutement en ligne","logiciel recrutement en ligne","logiciel gestion recrutement en ligne","logiciel de staffing en ligne","logiciel acquisition de talents en ligne","logiciel embauche en ligne"],
      employer_recruitment_systems: ["système de suivi des candidats","logiciel ats recrutement","ats système de recrutement","ats pour employeurs","ats pour recruteurs","système ats entreprise","gestion des candidatures logiciel","système de suivi des candidatures","plateforme de gestion des candidats","logiciel gestion candidatures rh","système de recrutement rh","logiciel embauche entreprise","ats système rh","système acquisition talents entreprise","système de suivi des candidats canada","logiciel ats recrutement canada","ats système de recrutement canada","ats pour employeurs canada","ats pour recruteurs canada","système ats entreprise canada","gestion des candidatures logiciel canada","système de suivi des candidatures canada","plateforme de gestion des candidats canada","logiciel gestion candidatures rh canada","système de recrutement rh canada","logiciel embauche entreprise canada","ats système rh canada","système acquisition talents entreprise canada","système de suivi des candidats en ligne","logiciel ats recrutement en ligne","ats système de recrutement en ligne","ats pour employeurs en ligne","ats pour recruteurs en ligne","système ats entreprise en ligne","gestion des candidatures logiciel en ligne","système de suivi des candidatures en ligne","plateforme de gestion des candidats en ligne","logiciel gestion candidatures rh en ligne","système de recrutement rh en ligne","logiciel embauche entreprise en ligne"],
      unrelated_academic_assignments: ["devoir rédaction de cv","aide devoir rédaction cv","devoir sur le cv","exercice rédaction cv","travail pratique cv","dissertation cv","mémoire rédaction cv","rapport rédaction cv","examen rédaction cv","projet rédaction cv étudiant","devoir cv collège","devoir cv université","corrigé exercice cv","pdf devoir rédaction cv","devoir rédaction de cv canada","aide devoir rédaction cv canada","devoir sur le cv canada","exercice rédaction cv canada","travail pratique cv canada","dissertation cv canada","mémoire rédaction cv canada","rapport rédaction cv canada","examen rédaction cv canada","projet rédaction cv étudiant canada","devoir cv collège canada","devoir cv université canada","corrigé exercice cv canada","pdf devoir rédaction cv canada","devoir rédaction de cv en ligne","aide devoir rédaction cv en ligne","devoir sur le cv en ligne","exercice rédaction cv en ligne","travail pratique cv en ligne","dissertation cv en ligne","mémoire rédaction cv en ligne","rapport rédaction cv en ligne","examen rédaction cv en ligne","projet rédaction cv étudiant en ligne","devoir cv collège en ligne","devoir cv université en ligne"],
      unrelated_resume_courses: ["cours de rédaction de cv","formation rédaction de cv","formation cv gratuit","cours cv en ligne","atelier rédaction cv","certification rédaction cv","tutoriel rédaction cv","leçon rédaction cv","masterclass cv","bootcamp cv","programme formation cv","cours rédaction cv en ligne","webinaire rédaction cv","séminaire cv","cours de rédaction de cv canada","formation rédaction de cv canada","formation cv gratuit canada","cours cv en ligne canada","atelier rédaction cv canada","certification rédaction cv canada","tutoriel rédaction cv canada","leçon rédaction cv canada","masterclass cv canada","bootcamp cv canada","programme formation cv canada","cours rédaction cv en ligne canada","webinaire rédaction cv canada","séminaire cv canada","cours de rédaction de cv gratuit","formation rédaction de cv gratuite","formation cv en ligne gratuite","cours cv en ligne gratuit","atelier rédaction cv gratuit","certification rédaction cv gratuite","tutoriel rédaction cv gratuit","leçon rédaction cv gratuite","masterclass cv gratuite","bootcamp cv gratuit","programme formation cv gratuit","webinaire rédaction cv gratuit"],
      irrelevant_cv_ats_meanings: ["ats signification","ats définition","ats acronyme","que signifie ats","ats inverseur de source","ats commutateur automatique","ats système de transport","ats contrôle de trafic","ats électrique","ats automatisme","ats ingénierie","ats médical","ats technique","ats sigle","cv coefficient de variation","cv vanne de régulation","cv tension constante","cv joint homocinétique","cv cardiaque","cv médical","cv électrique","cv technique","cv automobile","cv sigle","cv signification","cv définition","cv inverseur","cv clapet anti-retour","cv variation","cv symbole","cv schéma","cv principe de fonctionnement","cv types","ats symbole","ats schéma","ats principe de fonctionnement","ats types","ats vs","cv vs","ats explication"],
      unrelated_software_downloads: ["télécharger logiciel antivirus","télécharger logiciel pilote","télécharger logiciel windows","télécharger logiciel office","télécharger logiciel retouche photo","télécharger logiciel montage vidéo","télécharger logiciel jeu","télécharger logiciel comptabilité","télécharger logiciel crm","télécharger logiciel navigateur","télécharger logiciel pdf","téléchargement logiciel gratuit","logiciel pour pc télécharger","logiciel windows 11 télécharger","logiciel mac télécharger","logiciel android télécharger","logiciel apk télécharger","télécharger logiciel version complète","installateur logiciel télécharger","télécharger logiciel antivirus canada","télécharger logiciel pilote canada","télécharger logiciel windows canada","télécharger logiciel office canada","télécharger logiciel retouche photo canada","télécharger logiciel montage vidéo canada","télécharger logiciel jeu canada","télécharger logiciel comptabilité canada","télécharger logiciel crm canada","télécharger logiciel navigateur canada","télécharger logiciel pdf canada","téléchargement logiciel gratuit canada","logiciel pour pc télécharger canada","logiciel windows 11 télécharger canada","logiciel mac télécharger canada","logiciel android télécharger canada","logiciel apk télécharger canada","télécharger logiciel version complète canada","installateur logiciel télécharger canada","logiciel antivirus gratuit télécharger","logiciel pilote gratuit télécharger"],
      irrelevant_educational_searches: ["fiche pédagogique cv","exercice cv pdf","plan de cours cv","programme rédaction cv","syllabus cv","quiz cv","questionnaire cv","évaluation cv","grille évaluation cv","activité pédagogique cv","fiche révision cv","cours cv powerpoint","présentation cv ppt","manuel rédaction cv","livre rédaction cv pdf","plan de leçon cv","atelier cv école","activité cv lycée","activité cv collège","fiche pédagogique cv canada","exercice cv pdf canada","plan de cours cv canada","programme rédaction cv canada","syllabus cv canada","quiz cv canada","questionnaire cv canada","évaluation cv canada","grille évaluation cv canada","activité pédagogique cv canada","fiche révision cv canada","cours cv powerpoint canada","présentation cv ppt canada","manuel rédaction cv canada","livre rédaction cv pdf canada","plan de leçon cv canada","atelier cv école canada","activité cv lycée canada","activité cv collège canada","fiche pédagogique cv en ligne","exercice cv pdf en ligne","plan de cours cv en ligne"],
      other_non_commercial: ["comment écrire un cv gratuitement","conseils cv","astuces cv","aide cv gratuite","exemples de cv","exemple de cv","guide rédaction cv","checklist cv","signification cv","définition cv","synonyme cv","que veut dire cv","forum cv","communauté cv","blog cv","article cv","vidéo cv","youtube cv","cv exemple pdf","modèle cv information","conseils rédaction cv","astuces rédaction cv","tutoriel cv gratuit","comment écrire un cv gratuitement canada","conseils cv canada","astuces cv canada","aide cv gratuite canada","exemples de cv canada","exemple de cv canada","guide rédaction cv canada","checklist cv canada","signification cv canada","définition cv canada","synonyme cv canada","que veut dire cv canada","forum cv canada","communauté cv canada","blog cv canada","article cv canada","vidéo cv canada","youtube cv canada"],
    },
  },
  ES: {
    mods: {
      free_tool: ["canadá","toronto","montreal","vancouver","calgary","ottawa","edmonton","winnipeg","halifax","mississauga","brampton","québec","ontario","columbia británica","alberta","2024","2025","2026","en línea","sin tarjeta de crédito","sin registro","sin iniciar sesión","sin pago","sin correo","sin cuenta","descarga instantánea","descargar","para estudiantes","para principiantes","para buscadores de empleo","para recién llegados","para inmigrantes","para graduados","para profesionales","para canadienses","reddit","opiniones","aplicación","sitio web","móvil","android","pdf","word","google docs","imprimible"],
      jobs: ["canadá","toronto","montreal","vancouver","calgary","ottawa","edmonton","winnipeg","halifax","remoto","teletrabajo","desde casa","medio tiempo","tiempo completo","nivel inicial","sin experiencia","en línea","2025","2026","contratación","indeed","linkedin","freelance","contrato","urgente","inmediato","cerca de mí","españa","méxico"],
      piracy: ["descarga gratis","versión completa","crackeado","crack completo","clave de serie","clave de licencia","clave de activación","premium desbloqueado","versión pro","sin encuesta","para pc","para mac","windows","android","ios","reddit","torrent","2025","2026","canadá","descargar gratis","versión completa gratis","sin encuesta","mod apk","premium mod","desbloqueado","pirata","parcheado","portable","instalador offline"],
      academic: ["canadá","toronto","montreal","vancouver","universidad","colegio","secundaria","grado","posgrado","maestría","doctorado","tarea","ensayo","tesis","2025","2026","en línea","ayuda","pdf","ejemplo","respuesta","solución","hoja de trabajo","rúbrica","cuestionario","plan de clase","examen","monografía","trabajo práctico"],
      courses: ["canadá","toronto","montreal","vancouver","en línea","gratis","certificación","certificado","principiante","avanzado","2025","2026","universidad","colegio","bootcamp","masterclass","webinar","taller","lección","módulo","sílabo","plan de estudios","udemy","coursera","youtube","pdf","opiniones","para principiantes","para estudiantes","profesional"],
      recruitment_software: ["canadá","toronto","montreal","vancouver","en línea","prueba gratis","precio","precios","demo","opiniones","comparación","empresa","pequeña empresa","para agencias","para rrhh","para reclutadores","para selección","cloud","saas","mejor","top","2025","2026","g2","capterra","proveedor","plataforma","sistema","herramientas","solución","gestión","automatización","crm"],
      software_download: ["descarga gratis","para pc","para windows","para mac","android","ios","crackeado","versión completa","clave de serie","clave de licencia","clave de activación","2025","2026","canadá","reddit","torrent","sin encuesta","instalador offline","portable","última versión","windows 11","windows 10","64 bits","instalación","descargar gratis","versión completa gratis","premium","versión pro"],
      academic_assignment: ["canadá","toronto","montreal","vancouver","universidad","colegio","secundaria","grado","posgrado","maestría","doctorado","2025","2026","en línea","ayuda","pdf","ejemplo","respuesta","solución","trabajo práctico","tarea","examen","ayuda con tareas","tutor"],
      education: ["canadá","toronto","montreal","vancouver","universidad","colegio","secundaria","profesor","aula","imprimible","pdf","hoja de trabajo","rúbrica","cuestionario","examen","respuestas","lección","actividad","2025","2026","en línea","ejemplo","plantilla","estudio","sílabo","curso","powerpoint"],
      meanings: ["significado","definición","forma completa","acrónimo","explicación","qué significa","wikipedia","pdf","canadá","símbolo","diagrama","principio de funcionamiento","tipos","vs","guía","resumen"],
      other: ["canadá","toronto","montreal","vancouver","para principiantes","para estudiantes","para buscadores de empleo","2025","2026","en línea","reddit","consejos","guía","ejemplos","gratis","pdf","plantilla word","tips","lista de verificación","blog","video","youtube","foro","significado","definición","muestra","descarga pdf","en canadá","para canadienses"],
    },
    categories: {
      free_resume_builders: ["creador de curriculum gratis","creador de cv gratis","generador de curriculum gratis","generador de cv gratis","creador de curriculum vitae gratis","creador de cv online gratis","hacer curriculum gratis","hacer cv gratis","crear curriculum gratis","crear cv gratis","creador de cv sin costo","creador de curriculum sin pago","creador de cv gratis sin registro","creador de cv gratis sin cuenta","creador de cv gratis sin tarjeta de crédito","aplicación para hacer curriculum gratis","software para curriculum gratis","mejor creador de curriculum gratis","creador de curriculum gratis pdf","creador de curriculum gratis word","creador de curriculum gratis google docs","creador de curriculum gratis sin marca de agua","creador de curriculum gratis sin correo","creador de curriculum gratis reddit","opiniones creador de curriculum gratis","plantilla curriculum gratis","curriculum gratis para descargar","creador de currículum gratis","creador de currículum online gratis","creador de currículum gratis sin registro","creador de currículum gratis sin cuenta","creador de currículum gratis sin pago","creador de currículum gratis sin tarjeta","creador de currículum gratis para estudiantes","creador de currículum gratis para principiantes","creador de currículum gratis canadá","creador de currículum gratis toronto","creador de currículum gratis montreal","creador de currículum gratis vancouver","crear currículum gratis en línea"],
      free_resume_templates: ["plantilla de curriculum gratis","plantillas de curriculum gratis","plantilla cv gratis","plantilla curriculum gratis descargar","descargar plantilla de curriculum gratis","modelo de curriculum gratis","modelos de curriculum gratis","ejemplo de curriculum gratis","plantilla curriculum simple gratis","plantilla curriculum profesional gratis","plantilla curriculum moderno gratis","plantilla curriculum en blanco gratis","formato de curriculum gratis","plantilla curriculum word gratis","plantilla curriculum pdf gratis","plantilla curriculum google docs gratis","plantilla de currículum gratis","plantillas de currículum gratis","modelo de currículum gratis","ejemplo de currículum gratis","plantilla currículum simple gratis","plantilla currículum profesional gratis","plantilla currículum moderno gratis","plantilla currículum en blanco gratis","formato currículum gratis","plantilla currículum word gratis","plantilla currículum pdf gratis","plantilla currículum google docs gratis","plantilla curriculum gratis canadá","plantilla curriculum gratis sin registro","plantilla curriculum gratis sin marca de agua","plantilla curriculum gratis para estudiantes","plantilla curriculum gratis para principiantes","modelo curriculum gratis canadá","ejemplo curriculum gratis canadá","formato curriculum gratis canadá","plantilla de curriculum gratis en línea","plantilla de curriculum gratis imprimible","plantilla curriculum gratis descargar pdf","plantilla curriculum gratis descargar word"],
      free_cv_generators: ["generador de curriculum gratis sin pago","generador de cv gratis sin tarjeta de crédito","generador de curriculum gratis sin registro","generador de cv gratis sin marca de agua","generador de curriculum gratis sin correo","generador de cv gratis sin cuenta","generador de curriculum gratis ilimitado","creador de cv online sin pagar","generador de cv gratis para siempre","aplicación generador de curriculum gratis","sitio generador de curriculum gratis","opiniones generador de curriculum gratis","generador de curriculum gratis reddit","hacer cv online gratis sin pago","generador de currículum gratis sin pago","generador de currículum gratis sin registro","generador de currículum gratis sin cuenta","generador de currículum gratis sin correo","generador de currículum gratis ilimitado","creador de currículum online sin pagar","generador de currículum gratis para siempre","aplicación generador de currículum gratis","sitio generador de currículum gratis","opiniones generador de currículum gratis","generador de currículum gratis reddit","hacer currículum online gratis sin pago","generador de cv sin costo","generador de cv sin pago","generador de curriculum sin costo","generador de curriculum sin pago","generador de cv gratis sin iniciar sesión","generador de curriculum gratis sin iniciar sesión","creador de cv gratis ilimitado","creador de curriculum gratis ilimitado","generador de currículum gratis canadá","generador de cv gratis canadá","generador de curriculum gratis canadá","generador de currículum gratis toronto","generador de currículum gratis montreal","generador de currículum gratis vancouver"],
      free_word_templates: ["plantilla de curriculum word gratis","plantilla curriculum word gratis","descargar plantilla curriculum word gratis","plantilla de curriculum microsoft word gratis","plantilla cv gratis para word","formato curriculum word gratis","documento word curriculum gratis","plantilla curriculum word gratis sin registro","plantilla de currículum word gratis","plantilla currículum word gratis","descargar plantilla currículum word gratis","plantilla currículum microsoft word gratis","formato currículum word gratis","documento word currículum gratis","plantilla currículum word gratis sin registro","plantilla curriculum word gratis canadá","plantilla curriculum word gratis 2025","plantilla curriculum word gratis 2026","plantilla curriculum word gratis para estudiantes","plantilla curriculum word gratis para principiantes","plantilla currículum word gratis canadá","plantilla currículum word gratis 2025","plantilla currículum word gratis 2026","plantilla currículum word gratis para estudiantes","plantilla currículum word gratis para principiantes","plantilla curriculum gratis en word","plantilla currículum gratis en word","plantilla curriculum gratis para ms word","plantilla currículum gratis para ms word","plantilla curriculum gratis archivo word","plantilla currículum gratis archivo word","plantilla curriculum gratis documento word","plantilla currículum gratis documento word","formato curriculum gratis word","formato currículum gratis word","plantilla curriculum word gratuita","plantilla currículum word gratuita","descargar curriculum word gratis","descargar currículum word gratis"],
      free_pdf_downloads: ["descargar curriculum pdf gratis","curriculum pdf gratis","curriculum vitae pdf gratis","descargar cv pdf gratis","cv pdf gratis","plantilla curriculum pdf gratis descargar","ejemplo curriculum pdf gratis","formato curriculum pdf gratis","archivo pdf curriculum gratis","descargar currículum pdf gratis","currículum pdf gratis","currículum vitae pdf gratis","plantilla currículum pdf gratis descargar","ejemplo currículum pdf gratis","formato currículum pdf gratis","archivo pdf currículum gratis","curriculum pdf gratis canadá","cv pdf gratis canadá","curriculum vitae pdf gratis canadá","descargar curriculum pdf gratis canadá","descargar cv pdf gratis canadá","plantilla curriculum pdf gratis","curriculum pdf gratis sin registro","curriculum pdf gratis sin marca de agua","curriculum pdf gratis para estudiantes","curriculum pdf gratis para principiantes","curriculum pdf gratis imprimible","curriculum pdf gratis 2025","curriculum pdf gratis 2026","currículum pdf gratis sin registro","currículum pdf gratis sin marca de agua","currículum pdf gratis para estudiantes","currículum pdf gratis para principiantes","currículum pdf gratis imprimible","currículum pdf gratis 2025","currículum pdf gratis 2026","descargar curriculum vitae pdf gratis","curriculum vitae formato pdf gratis","descargar hoja de vida pdf gratis","plantilla curriculum gratis pdf"],
      free_resume_checking: ["revisión de curriculum gratis","revisar curriculum gratis","analisis de curriculum gratis","analizar curriculum gratis","evaluacion de curriculum gratis","revision cv gratis","revisar cv gratis","verificador de curriculum gratis","chequeo de curriculum gratis","puntuacion de curriculum gratis","critica de curriculum gratis","revision profesional curriculum gratis","análisis de curriculum gratis","análisis de currículum gratis","evaluación de curriculum gratis","evaluación de currículum gratis","revisión cv gratis","revisar cv gratis en línea","verificador de currículum gratis","chequeo de currículum gratis","puntuación de currículum gratis","crítica de currículum gratis","revisión profesional de currículum gratis","revisión de currículum gratis canadá","revisar currículum gratis canadá","analisis de curriculum gratis canadá","evaluacion de curriculum gratis canadá","revision cv gratis canadá","verificador de curriculum gratis canadá","chequeo de curriculum gratis canadá","puntuacion de curriculum gratis canadá","revision de curriculum gratis en línea","revisar curriculum gratis en línea","analisis de curriculum gratis en línea","evaluacion de curriculum gratis en línea","revision cv gratis en línea","verificador de curriculum gratis en línea","revision de curriculum gratis reddit","revisar curriculum gratis reddit","analisis de curriculum gratis reddit"],
      free_ats_scanning: ["escaneo ats gratis","escaner ats gratis","verificador ats gratis","prueba ats gratis","puntuacion ats gratis","analisis ats gratis","analisis cv ats gratis","optimizacion ats gratis","herramienta ats gratis","software ats gratis","revisar cv ats gratis","escanear cv ats gratis","chequeo ats gratis","escaneo ats gratis canadá","escaner ats gratis canadá","verificador ats gratis canadá","prueba ats gratis canadá","puntuación ats gratis","análisis ats gratis","análisis cv ats gratis","optimización ats gratis","herramienta ats gratis en línea","software ats gratis en línea","revisar cv ats gratis en línea","escanear cv ats gratis en línea","chequeo ats gratis en línea","analisis ats gratis canadá","optimizacion ats gratis canadá","herramienta ats gratis canadá","software ats gratis canadá","revisar cv ats gratis canadá","escanear cv ats gratis canadá","analisis cv ats gratis canadá","escaneo ats gratis en línea","escaner ats gratis en línea","verificador ats gratis en línea","prueba ats gratis en línea","puntuacion ats gratis en línea","analisis ats gratis en línea","analisis cv ats gratis en línea"],
      free_open_source_resume_software: ["software curriculum open source","creador de curriculum open source","generador de curriculum open source","creador cv open source","generador cv open source","software cv gratis open source","creador cv github","generador curriculum github","plantilla curriculum latex gratis","plantilla curriculum overleaf gratis","editor curriculum open source","creador cv linux","creador cv ubuntu","curriculum json gratis","software currículum open source","creador de currículum open source","generador de currículum open source","software currículum gratis open source","creador currículum github","generador currículum github","plantilla currículum latex gratis","plantilla currículum overleaf gratis","editor currículum open source","creador currículum linux","creador currículum ubuntu","currículum json gratis","software curriculum open source canadá","creador de curriculum open source canadá","generador de curriculum open source canadá","creador cv open source canadá","generador cv open source canadá","software cv gratis open source canadá","creador cv github canadá","generador curriculum github canadá","plantilla curriculum latex gratis canadá","plantilla curriculum overleaf gratis canadá","editor curriculum open source canadá","creador cv linux canadá","creador cv ubuntu canadá","curriculum json gratis canadá"],
      pirated_cracked_software: ["creador de curriculum crack","software curriculum crack","creador cv crack","generador cv crack","creador de curriculum crackeado","programa para curriculum crack","creador de curriculum gratis version completa","creador cv version completa gratis","creador de curriculum torrent","creador cv keygen","creador de curriculum licencia gratis","clave de activacion creador de curriculum","creador de curriculum parche","creador de curriculum pirata","creador de curriculum mod apk","creador de curriculum premium apk","descargar creador de curriculum crack","creador de currículum crack","software currículum crack","creador currículum crack","generador currículum crack","creador de currículum crackeado","programa para currículum crack","creador de currículum gratis versión completa","creador currículum versión completa gratis","creador de currículum torrent","creador currículum keygen","creador de currículum licencia gratis","clave de activación creador de currículum","creador de currículum parche","creador de currículum pirata","creador de currículum mod apk","creador de currículum premium apk","descargar creador de currículum crack","creador de curriculum crack canadá","software curriculum crack canadá","creador cv crack canadá","generador cv crack canadá","creador de curriculum crackeado canadá","programa para curriculum crack canadá"],
      unauthorized_premium_access: ["cuenta premium creador de curriculum gratis","cuenta pro creador de curriculum gratis","creador de curriculum premium gratis","creador de curriculum premium desbloqueado","cuenta compartida creador de curriculum","generador de cuentas creador de curriculum","creador de curriculum saltar pago","creador de curriculum version premium gratis","creador de curriculum apk premium","creador de curriculum licencia gratis","clave de licencia falsa creador de curriculum","creador de curriculum bypass","cuenta crackeada creador de curriculum","creador de curriculum mod premium","cuenta premium creador de currículum gratis","cuenta pro creador de currículum gratis","creador de currículum premium gratis","creador de currículum premium desbloqueado","cuenta compartida creador de currículum","generador de cuentas creador de currículum","creador de currículum saltar pago","creador de currículum versión premium gratis","creador de currículum apk premium","creador de currículum licencia gratis","clave de licencia falsa creador de currículum","creador de currículum bypass","cuenta crackeada creador de currículum","creador de currículum mod premium","cuenta premium creador de curriculum gratis canadá","cuenta pro creador de curriculum gratis canadá","creador de curriculum premium gratis canadá","creador de curriculum premium desbloqueado canadá","cuenta compartida creador de curriculum canadá","generador de cuentas creador de curriculum canadá","creador de curriculum saltar pago canadá","creador de curriculum version premium gratis canadá","creador de curriculum apk premium canadá","creador de curriculum licencia gratis canadá","clave de licencia falsa creador de curriculum canadá","creador de curriculum bypass canadá"],
      resume_writing_jobs: ["empleo redactor de curriculum","trabajo redactor de curriculum","ofertas de empleo redactor curriculum","vacante redactor de curriculum","puesto redactor de curriculum","trabajo redaccion de curriculum","empleo redactor cv","trabajo redactor cv","ofertas redactor cv","empleo redactor curriculum remoto","trabajo redactor curriculum desde casa","empleo redactor curriculum sin experiencia","vacantes redactor curriculum","contratacion redactor curriculum","empleo redacción de curriculum","trabajo redacción de curriculum","ofertas de empleo redactor currículum","vacante redactor de currículum","puesto redactor de currículum","trabajo redacción de currículum","empleo redactor currículum","trabajo redactor currículum","ofertas redactor currículum","empleo redactor currículum remoto","trabajo redactor currículum desde casa","empleo redactor currículum sin experiencia","vacantes redactor currículum","contratación redactor currículum","empleo redactor de curriculum canadá","trabajo redactor de curriculum canadá","ofertas de empleo redactor curriculum canadá","vacante redactor de curriculum canadá","puesto redactor de curriculum canadá","trabajo redaccion de curriculum canadá","empleo redactor cv canadá","trabajo redactor cv canadá","ofertas redactor cv canadá","empleo redactor curriculum remoto canadá","trabajo redactor curriculum desde casa canadá"],
      resume_writing_freelance_jobs: ["empleo freelance redactor curriculum","trabajo freelance redactor cv","freelance redaccion de curriculum","redactor curriculum freelance","trabajos freelance redactor cv","proyectos redaccion curriculum freelance","redactor curriculum remoto freelance","contratar redactor curriculum freelance","tarifas redactor curriculum freelance","empleo freelance redactor currículum","trabajo freelance redactor currículum","freelance redacción de currículum","redactor currículum freelance","trabajos freelance redactor currículum","proyectos redacción currículum freelance","redactor currículum remoto freelance","contratar redactor currículum freelance","tarifas redactor currículum freelance","empleo freelance redactor curriculum canadá","trabajo freelance redactor cv canadá","freelance redaccion de curriculum canadá","redactor curriculum freelance canadá","trabajos freelance redactor cv canadá","proyectos redaccion curriculum freelance canadá","redactor curriculum remoto freelance canadá","contratar redactor curriculum freelance canadá","tarifas redactor curriculum freelance canadá","empleo freelance redactor currículum canadá","trabajo freelance redactor currículum canadá","freelance redacción de currículum canadá","redactor currículum freelance canadá","trabajos freelance redactor currículum canadá","proyectos redacción currículum freelance canadá","redactor currículum remoto freelance canadá","contratar redactor currículum freelance canadá","tarifas redactor currículum freelance canadá","empleo redaccion curriculum freelance","trabajo redaccion cv freelance","mision redaccion curriculum freelance","proyecto redaccion cv freelance","freelance curriculum vitae"],
      unrelated_recruitment_software: ["software de reclutamiento","software reclutamiento","software gestion de reclutamiento","software de seleccion de personal","software adquisicion de talento","software de contratacion","software sourcing candidatos","crm de reclutamiento","plataforma de reclutamiento","software bolsa de empleo","software rrhh reclutamiento","automatizacion de reclutamiento","software agencia de empleo","software gestion de talento","software reclutamiento prueba gratis","software reclutamiento precio","demo software reclutamiento","software de reclutamiento canadá","software reclutamiento canadá","software gestión de reclutamiento canadá","software de selección de personal canadá","software adquisición de talento canadá","software de contratación canadá","software sourcing candidatos canadá","crm de reclutamiento canadá","plataforma de reclutamiento canadá","software bolsa de empleo canadá","software rrhh reclutamiento canadá","automatización de reclutamiento canadá","software agencia de empleo canadá","software gestión de talento canadá","software reclutamiento prueba gratis canadá","software reclutamiento precio canadá","demo software reclutamiento canadá","software de reclutamiento en línea","software reclutamiento en línea","software gestión de reclutamiento en línea","software de selección de personal en línea","software adquisición de talento en línea","software de contratación en línea"],
      employer_recruitment_systems: ["sistema de seguimiento de candidatos","software ats reclutamiento","ats sistema de reclutamiento","ats para empleadores","ats para reclutadores","sistema ats empresarial","software gestion de candidatos","sistema de seguimiento de postulantes","plataforma de gestion de candidatos","software gestion candidatos rrhh","sistema de reclutamiento rrhh","software contratacion empresa","ats sistema rrhh","plataforma adquisicion de talento","sistema de seguimiento de candidatos canadá","software ats reclutamiento canadá","ats sistema de reclutamiento canadá","ats para empleadores canadá","ats para reclutadores canadá","sistema ats empresarial canadá","software gestión de candidatos canadá","sistema de seguimiento de postulantes canadá","plataforma de gestión de candidatos canadá","software gestión candidatos rrhh canadá","sistema de reclutamiento rrhh canadá","software contratación empresa canadá","ats sistema rrhh canadá","plataforma adquisición de talento canadá","sistema de seguimiento de candidatos en línea","software ats reclutamiento en línea","ats sistema de reclutamiento en línea","ats para empleadores en línea","ats para reclutadores en línea","sistema ats empresarial en línea","software gestión de candidatos en línea","sistema de seguimiento de postulantes en línea","plataforma de gestión de candidatos en línea","software gestión candidatos rrhh en línea","sistema de reclutamiento rrhh en línea","software contratación empresa en línea"],
      unrelated_academic_assignments: ["tarea redaccion de curriculum","trabajo practico curriculum","ensayo curriculum vitae","monografia curriculum","tesis curriculum vitae","trabajo academico curriculum","examen de curriculum","actividad curriculum vitae","proyecto escolar curriculum","tarea curriculum universidad","tarea curriculum colegio","pdf tarea redaccion curriculum","ayuda tarea curriculum","tarea redacción de curriculum","trabajo práctico currículum","ensayo currículum vitae","monografía currículum","tesis currículum vitae","trabajo académico currículum","examen de currículum","actividad currículum vitae","proyecto escolar currículum","tarea currículum universidad","tarea currículum colegio","pdf tarea redacción currículum","ayuda tarea currículum","tarea redaccion de curriculum canadá","trabajo practico curriculum canadá","ensayo curriculum vitae canadá","monografia curriculum canadá","tesis curriculum vitae canadá","trabajo academico curriculum canadá","examen de curriculum canadá","actividad curriculum vitae canadá","proyecto escolar curriculum canadá","tarea curriculum universidad canadá","tarea curriculum colegio canadá","pdf tarea redaccion curriculum canadá","ayuda tarea curriculum canadá"],
      unrelated_resume_courses: ["curso de redaccion de curriculum","curso redaccion cv","curso de curriculum gratis","entrenamiento redaccion curriculum","clase de curriculum vitae","taller de curriculum","certificacion redaccion curriculum","tutorial redaccion cv","leccion de curriculum","masterclass curriculum","bootcamp curriculum","programa de curso cv","curso redaccion curriculum online","webinar curriculum","seminario curriculum","curso de redacción de curriculum","curso redacción currículum","curso de currículum gratis","entrenamiento redacción currículum","clase de currículum vitae","taller de currículum","certificación redacción currículum","tutorial redacción currículum","lección de currículum","masterclass currículum","bootcamp currículum","programa de curso currículum","curso redacción currículum online","webinar currículum","seminario currículum","curso de redaccion de curriculum canadá","curso redaccion cv canadá","curso de curriculum gratis canadá","entrenamiento redaccion curriculum canadá","clase de curriculum vitae canadá","taller de curriculum canadá","certificacion redaccion curriculum canadá","tutorial redaccion cv canadá","leccion de curriculum canadá","masterclass curriculum canadá"],
      irrelevant_cv_ats_meanings: ["ats significado","ats definicion","ats acronimo","que significa ats","ats interruptor de transferencia","ats transferencia automatica","ats sistema de trafico","ats control de trafico","ats electrico","ats automatizacion","ats ingenieria","ats medico","ats tecnico","ats sigla","cv coeficiente de variacion","cv valvula de control","cv voltaje constante","cv articulacion homocinetica","cv cardiovascular","cv medico","cv electrico","cv tecnico","cv automotriz","cv sigla","cv significado","cv definicion","cv interruptor","cv valvula antirretorno","cv variacion","cv simbolo","cv diagrama","cv principio de funcionamiento","cv tipos","ats símbolo","ats diagrama","ats principio de funcionamiento","ats tipos","ats vs","cv vs","ats explicación","ats definición","ats acrónimo","qué significa ats","ats eléctrico","ats automatización","ats ingeniería","ats médico","ats técnico","cv coeficiente de variación","cv válvula de control","cv voltaje constante","cv articulación homocinética","cv médico","cv eléctrico","cv técnico","cv símbolo","cv definición"],
      unrelated_software_downloads: ["descargar software antivirus","descargar software controladores","descargar software windows","descargar software office","descargar software edicion de fotos","descargar software edicion de video","descargar software juegos","descargar software contabilidad","descargar software crm","descargar software navegador","descargar software pdf","descargar software gratis","software para pc descargar","software windows 11 descargar","software mac descargar","software android descargar","software apk descargar","descargar software version completa","instalador software descargar","descargar software antivirus canadá","descargar software controladores canadá","descargar software windows canadá","descargar software office canadá","descargar software edición de fotos","descargar software edición de video","descargar software juegos canadá","descargar software contabilidad canadá","descargar software crm canadá","descargar software navegador canadá","descargar software pdf canadá","descargar software gratis canadá","software para pc descargar canadá","software windows 11 descargar canadá","software mac descargar canadá","software android descargar canadá","software apk descargar canadá","descargar software versión completa","instalador software descargar canadá","software antivirus gratis descargar","software controladores gratis descargar"],
      irrelevant_educational_searches: ["plan de clase curriculum","hoja de trabajo curriculum","rubrica curriculum vitae","leccion de curriculum","actividad curriculum vitae","cuestionario curriculum","examen de curriculum preguntas","preguntas de examen curriculum","temario curriculum","silabo curriculum","plan de estudios curriculum","libro de curriculum pdf","texto redaccion curriculum","actividades de clase curriculum","plan de clase curriculum secundaria","plan de clase curriculum universidad","presentacion curriculum ppt","powerpoint curriculum vitae","plan de clase currículum","hoja de trabajo currículum","rúbrica currículum vitae","lección de currículum","actividad currículum vitae","cuestionario currículum","examen de currículum preguntas","preguntas de examen currículum","temario currículum","sílabo currículum","plan de estudios currículum","libro de currículum pdf","texto redacción currículum","actividades de clase currículum","plan de clase currículum secundaria","plan de clase currículum universidad","presentación currículum ppt","powerpoint currículum vitae","plan de clase curriculum canadá","hoja de trabajo curriculum canadá","rubrica curriculum vitae canadá","leccion de curriculum canadá"],
      other_non_commercial: ["como escribir un curriculum gratis","consejos para curriculum","tips para curriculum","ayuda curriculum gratis","ejemplos de curriculum","ejemplo de curriculum","guia para curriculum","checklist curriculum","significado de curriculum","definicion de curriculum","sinonimo de curriculum","que es un curriculum","foro curriculum","comunidad curriculum","blog curriculum","articulo curriculum","video curriculum","youtube curriculum","ejemplo curriculum pdf","consejos redaccion curriculum","tutorial curriculum gratis","informacion curriculum","como escribir un currículum gratis","consejos para currículum","tips para currículum","ayuda currículum gratis","ejemplos de currículum","ejemplo de currículum","guía para currículum","checklist currículum","significado de currículum","definición de currículum","sinónimo de currículum","qué es un currículum","foro currículum","comunidad currículum","blog currículum","artículo currículum","video currículum","youtube currículum"],
    },
  },
};

function stripDiacritics(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function cleanPhrase(s) {
  return String(s)
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^\p{L}\p{N}'\- ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function keyOf(s) {
  return stripDiacritics(cleanPhrase(s)).replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

function tokenize(s) {
  return keyOf(s).split(' ').filter(Boolean);
}

const POSITIVE = POSITIVE_KEYWORDS.map((p) => ({
  phrase: keyOf(p),
  tokens: new Set(tokenize(p)),
}));

function conflictsWithPositive(phrase) {
  const pKey = keyOf(phrase);
  const pTokens = tokenize(phrase);
  if (pTokens.length < 2) return true;
  for (const pos of POSITIVE) {
    if (pKey === pos.phrase) return true;
    if (pos.phrase.includes(pKey)) return true;
    // If all negative tokens are present in a positive keyword, this negative
    // could block that positive keyword or a close variant.
    if (pTokens.every((t) => pos.tokens.has(t))) return true;
  }
  return false;
}

function validateCandidate(phrase, rawBase) {
  const c = cleanPhrase(phrase);
  if (!c) return 'empty';
  const words = c.split(' ').filter(Boolean);
  if (words.length < 2) return 'single_word';
  if (words.length > 10) return 'over_10_words';
  if (c.length < 6 || c.length > 80) return 'length_out_of_range';
  const seen = new Set();
  for (const w of words) {
    if (seen.has(w)) return 'repeated_word';
    seen.add(w);
  }
  if (!/^[\p{L}\p{N}][\p{L}\p{N}'\- ]*[\p{L}\p{N}]$/u.test(c)) return 'invalid_characters';
  // Remove obvious platform/format contradictions (e.g. "apk for mac", "pdf word").
  if (/\bapk\b/.test(c) && /(for pc|pour pc|para pc|for mac|pour mac|para mac|windows|ios|linux|ubuntu)/.test(c)) {
    return 'platform_conflict';
  }
  if (/windows/.test(c) && /(for mac|pour mac|para mac|\bios\b|linux|ubuntu|android)/.test(c)) {
    return 'platform_conflict';
  }
  if (/\bpdf\b/.test(c) && /(word|google docs|powerpoint|\bppt\b)/.test(c)) {
    return 'format_conflict';
  }
  if (rawBase && keyOf(rawBase) === c) return 'base_only';
  if (conflictsWithPositive(c)) return 'positive_keyword_conflict';
  // Avoid exact brand-name positives or Resumora trademark misuse.
  if (/(^|\s)resumora(\s|$)/.test(keyOf(c))) return 'brand_conflict';
  return null;
}

function buildLanguage(lang) {
  const data = DATA[lang];
  const rows = [];
  const stats = { raw: 0, duplicate: 0, invalid: 0, conflict: 0, out: [] };
  const seenLang = new Set();
  for (const [catIdx, cat] of CATEGORIES.entries()) {
    const bases = data.categories[cat.id] || [];
    const mods = data.mods[cat.group] || [];
    for (const base of bases) {
      const variants = [base, ...mods.map((m) => `${base} ${m}`)];
      for (const raw of variants) {
        stats.raw += 1;
        const c = cleanPhrase(raw);
        if (!c) { stats.invalid += 1; continue; }
        const baseClean = cleanPhrase(base);
        const mod = c === baseClean ? '' : c.slice(baseClean.length).trim();
        if (mod) {
          const baseWords = new Set(baseClean.split(' '));
          if (mod.split(' ').some((w) => baseWords.has(w))) { stats.invalid += 1; continue; }
        }
        const reason = validateCandidate(c, c === baseClean ? null : base);
        if (reason === 'positive_keyword_conflict' || reason === 'brand_conflict') {
          stats.conflict += 1;
          continue;
        }
        if (reason) { stats.invalid += 1; continue; }
        const k = keyOf(c);
        if (seenLang.has(k)) { stats.duplicate += 1; continue; }
        seenLang.add(k);
        rows.push({
          keyword: c,
          language: lang,
          category: cat.label,
          categoryId: cat.id,
          categoryIndex: catIdx,
          searchIntent: cat.intent,
          priority: cat.priority,
          matchType: cat.match,
          risk: cat.risk,
          reason: cat.reason,
          key: k,
          isBase: c === baseClean,
        });
      }
    }
  }
  return { rows, stats };
}

const PRIORITY_RANK = { HIGH: 0, MEDIUM: 1, REVIEW: 2 };
const RISK_RANK = { Low: 0, Medium: 1, High: 2 };
const LANGS = ['EN', 'FR', 'ES'];
const TARGET_PER_LANG = 5000;

function selectBalanced(rows, targetCount) {
  // Round-robin across languages, then priority/risk/category order within each.
  const pools = {};
  for (const lang of LANGS) {
    pools[lang] = rows
      .filter((r) => r.language === lang)
      .sort((a, b) =>
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        RISK_RANK[a.risk] - RISK_RANK[b.risk] ||
        a.categoryIndex - b.categoryIndex ||
        a.key.localeCompare(b.key)
      );
  }
  const idx = Object.fromEntries(LANGS.map((l) => [l, 0]));
  const used = new Set();
  const out = [];
  while (out.length < targetCount) {
    let progressed = false;
    for (const lang of LANGS) {
      if (out.length >= targetCount) break;
      while (idx[lang] < pools[lang].length && used.has(pools[lang][idx[lang]].key)) idx[lang] += 1;
      if (idx[lang] < pools[lang].length) {
        const row = pools[lang][idx[lang]++];
        used.add(row.key);
        out.push(row);
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  return out;
}

const allRowsRaw = [];
const statsByLang = {};
for (const lang of LANGS) {
  const { rows, stats } = buildLanguage(lang);
  statsByLang[lang] = { raw: stats.raw, uniqueBeforeSelect: rows.length, duplicate: stats.duplicate, invalid: stats.invalid, conflict: stats.conflict };
  allRowsRaw.push(...rows);
}

// Category weights ensure every category + all three priority levels are represented
// instead of letting the first HIGH categories consume the whole quota.
const CATEGORY_WEIGHTS = {
  free_resume_builders: 1.2,
  free_resume_templates: 1.15,
  free_cv_generators: 1.15,
  free_word_templates: 0.8,
  free_pdf_downloads: 0.8,
  free_resume_checking: 0.75,
  free_ats_scanning: 0.85,
  free_open_source_resume_software: 0.7,
  pirated_cracked_software: 1.1,
  unauthorized_premium_access: 0.8,
  resume_writing_jobs: 1.0,
  resume_writing_freelance_jobs: 0.75,
  unrelated_recruitment_software: 0.7,
  employer_recruitment_systems: 0.7,
  unrelated_academic_assignments: 0.8,
  unrelated_resume_courses: 0.75,
  irrelevant_cv_ats_meanings: 0.75,
  unrelated_software_downloads: 0.75,
  irrelevant_educational_searches: 0.7,
  other_non_commercial: 0.8,
};

function allocateQuotas(target, pools) {
  const cats = CATEGORIES.map((c) => c.id);
  const totalWeight = cats.reduce((s, id) => s + (CATEGORY_WEIGHTS[id] || 1), 0);
  const raw = cats.map((id) => ({ id, q: (target * (CATEGORY_WEIGHTS[id] || 1)) / totalWeight }));
  const quotas = Object.fromEntries(raw.map((r) => [r.id, Math.floor(r.q)]));
  let remaining = target - Object.values(quotas).reduce((a, b) => a + b, 0);
  const byFrac = raw.slice().sort((a, b) => (b.q - Math.floor(b.q)) - (a.q - Math.floor(a.q)));
  for (let i = 0; remaining > 0 && i < byFrac.length * 4; i += 1) {
    const id = byFrac[i % byFrac.length].id;
    quotas[id] += 1;
    remaining -= 1;
  }
  // Respect available pool sizes; redistribute any shortfall to categories with capacity.
  let short = 0;
  for (const id of cats) {
    const avail = (pools[id] || []).length;
    if (quotas[id] > avail) {
      short += quotas[id] - avail;
      quotas[id] = avail;
    }
  }
  const capacities = cats.filter((id) => (pools[id] || []).length > quotas[id]);
  let ci = 0;
  while (short > 0 && capacities.length > 0) {
    const id = capacities[ci % capacities.length];
    quotas[id] += 1;
    short -= 1;
    ci += 1;
  }
  return quotas;
}

// Select 5,000 per language; enforce global uniqueness across all three languages.
const globalUsed = new Set();
const selectedByLang = {};
const selectionStats = {};
for (const lang of LANGS) {
  const langRows = allRowsRaw.filter((r) => r.language === lang);
  const pools = {};
  for (const cat of CATEGORIES) {
    pools[cat.id] = langRows
      .filter((r) => r.categoryId === cat.id)
      .sort((a, b) =>
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        RISK_RANK[a.risk] - RISK_RANK[b.risk] ||
        a.key.localeCompare(b.key)
      );
  }
  const quotas = allocateQuotas(TARGET_PER_LANG, pools);
  const selected = [];
  const selectedKeys = new Set();
  let skippedCrossLang = 0;
  for (const cat of CATEGORIES) {
    let taken = 0;
    for (const row of pools[cat.id]) {
      if (taken >= quotas[cat.id]) break;
      if (globalUsed.has(row.key) || selectedKeys.has(row.key)) { skippedCrossLang += 1; continue; }
      globalUsed.add(row.key);
      selectedKeys.add(row.key);
      selected.push(row);
      taken += 1;
    }
  }
  // Fill any remaining slots from all remaining candidates (not already taken).
  if (selected.length < TARGET_PER_LANG) {
    const rest = langRows
      .filter((r) => !selectedKeys.has(r.key) && !globalUsed.has(r.key))
      .sort((a, b) =>
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        RISK_RANK[a.risk] - RISK_RANK[b.risk] ||
        a.categoryIndex - b.categoryIndex ||
        a.key.localeCompare(b.key)
      );
    for (const row of rest) {
      if (selected.length >= TARGET_PER_LANG) break;
      globalUsed.add(row.key);
      selectedKeys.add(row.key);
      selected.push(row);
    }
  }
  selectedByLang[lang] = selected;
  selectionStats[lang] = { selected: selected.length, skippedCrossLang };
}

const allSelected = LANGS.flatMap((l) => selectedByLang[l]);

// ---------- write files ----------
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(IMPORT_DIR, { recursive: true });

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function writeTxt(path, lines) {
  writeFileSync(path, lines.join('\n') + '\n', 'utf8');
}

const languageFiles = {
  EN: 'Resumora_Negative_Keywords_EN_5000.txt',
  FR: 'Resumora_Negative_Keywords_FR_5000.txt',
  ES: 'Resumora_Negative_Keywords_ES_5000.txt',
};

for (const lang of LANGS) {
  const rows = selectedByLang[lang];
  writeTxt(join(OUT_DIR, languageFiles[lang]), rows.map((r) => r.keyword));
  // Import CSV with recommended match types (for Editor / shared-list prep; not uploaded).
  const imp = ['Keyword,Match Type,Priority,Category,Language'];
  for (const r of rows) {
    imp.push([r.keyword, r.matchType, r.priority, r.category, r.language].map(csvEscape).join(','));
  }
  writeTxt(join(IMPORT_DIR, `Resumora_Negative_Keywords_${lang}_GoogleAds_Import.csv`), imp);
}

const masterLines = [
  'keyword,language,category,search_intent,exclusion_priority,recommended_negative_match_type,risk_of_blocking_paying_customers,reason_for_exclusion',
];
for (const lang of LANGS) {
  const rows = selectedByLang[lang].slice().sort((a, b) =>
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    RISK_RANK[a.risk] - RISK_RANK[b.risk] ||
    a.categoryIndex - b.categoryIndex ||
    a.key.localeCompare(b.key)
  );
  for (const r of rows) {
    masterLines.push(
      [
        r.keyword,
        r.language,
        r.category,
        r.searchIntent,
        r.priority,
        r.matchType,
        r.risk,
        r.reason,
      ].map(csvEscape).join(',')
    );
  }
}
writeTxt(join(OUT_DIR, 'Resumora_Negative_Keywords_Master_15000.csv'), masterLines);

// Priority pools: strongest HIGH/low-risk exclusions across all 3 languages,
// diversified across high-priority categories and languages (core base phrase
// before modifier variants) so files are immediately actionable.
const HIGH_CATEGORY_ORDER = [
  'pirated_cracked_software',
  'resume_writing_jobs',
  'unauthorized_premium_access',
  'resume_writing_freelance_jobs',
  'unrelated_academic_assignments',
  'free_resume_builders',
  'free_cv_generators',
  'free_resume_templates',
  'free_word_templates',
  'free_pdf_downloads',
  'unrelated_software_downloads',
  'irrelevant_educational_searches',
];

function selectPriority(n) {
  const buckets = {};
  for (const catId of HIGH_CATEGORY_ORDER) {
    for (const lang of LANGS) {
      buckets[`${catId}:${lang}`] = allSelected
        .filter((r) => r.priority === 'HIGH' && r.risk === 'Low' && r.categoryId === catId && r.language === lang)
        .sort((a, b) =>
          Number(b.isBase) - Number(a.isBase) ||
          a.key.split(' ').length - b.key.split(' ').length ||
          a.key.length - b.key.length ||
          a.key.localeCompare(b.key)
        );
    }
  }
  const idx = Object.fromEntries(Object.keys(buckets).map((k) => [k, 0]));
  const out = [];
  let progressed = true;
  while (out.length < n && progressed) {
    progressed = false;
    for (const catId of HIGH_CATEGORY_ORDER) {
      for (const lang of LANGS) {
        if (out.length >= n) break;
        const key = `${catId}:${lang}`;
        if (idx[key] < buckets[key].length) {
          out.push(buckets[key][idx[key]++]);
          progressed = true;
        }
      }
      if (out.length >= n) break;
    }
  }
  return out;
}

for (const n of [50, 250, 1000]) {
  const subset = selectPriority(n);
  writeTxt(join(OUT_DIR, `Resumora_Priority_Negatives_${n}.txt`), subset.map((r) => r.keyword));
}

// ---------- verification report ----------
const byLangCounts = Object.fromEntries(LANGS.map((l) => [l, selectedByLang[l].length]));
const priorityTotals = Object.fromEntries(['HIGH', 'MEDIUM', 'REVIEW'].map((p) => [p, allSelected.filter((r) => r.priority === p).length]));
const riskTotals = Object.fromEntries(['Low', 'Medium', 'High'].map((p) => [p, allSelected.filter((r) => r.risk === p).length]));
const matchTotals = Object.fromEntries(['Phrase', 'Exact', 'Broad'].map((p) => [p, allSelected.filter((r) => r.matchType === p).length]));
const categoryTotals = Object.fromEntries(CATEGORIES.map((c) => [c.label, allSelected.filter((r) => r.category === c.label).length]));
const priorityByLang = Object.fromEntries(LANGS.map((l) => [l, Object.fromEntries(['HIGH', 'MEDIUM', 'REVIEW'].map((p) => [p, selectedByLang[l].filter((r) => r.priority === p).length]))]));
const globalUniqueCount = new Set(allSelected.map((r) => r.key)).size;
const duplicateRemovedTotal = LANGS.reduce((s, l) => s + statsByLang[l].duplicate, 0);
const conflictRemovedTotal = LANGS.reduce((s, l) => s + statsByLang[l].conflict, 0);
const invalidRemovedTotal = LANGS.reduce((s, l) => s + statsByLang[l].invalid, 0);

const report = {
  generatedAt: new Date().toISOString(),
  purpose: 'Google Ads negative keyword lists for Resumora.net Power Resume Builder (offline; not uploaded)',
  campaign: { account: '975-348-9156', campaign: 'Power Resume Builder', geo: 'CA', currency: 'CAD', budget: { dailyAverageCad: 2, monthlyCeilingCad: 61, fundingMode: 'net20' }, languages: ['EN', 'FR', 'ES'] },
  counts: {
    perLanguageTarget: TARGET_PER_LANG,
    perLanguageSelected: byLangCounts,
    totalSelected: allSelected.length,
    globalUniqueCount,
    shortfall: Object.fromEntries(LANGS.map((l) => [l, Math.max(0, TARGET_PER_LANG - byLangCounts[l])])),
  },
  validation: {
    rawCandidatesGenerated: LANGS.reduce((s, l) => s + statsByLang[l].raw, 0),
    duplicatesRemovedWithinLanguage: duplicateRemovedTotal,
    positiveKeywordConflictsRemoved: conflictRemovedTotal,
    positiveKeywordConflictProbeFlagged: `${POSITIVE_KEYWORDS.filter((p) => conflictsWithPositive(p)).length}/${POSITIVE_KEYWORDS.length}`,
    invalidOrLowQualityRemoved: invalidRemovedTotal,
    crossLanguageDuplicatesSkipped: LANGS.reduce((s, l) => s + selectionStats[l].skippedCrossLang, 0),
    perLanguage: statsByLang,
    positiveKeywordsProtected: POSITIVE_KEYWORDS,
    rules: ['min 2 words / max 10 words', 'max 80 characters', 'no repeated words', 'no single-word exclusions', 'no Resumora brand exclusions', 'no token-subset conflict with positive keywords'],
  },
  priorityTotals,
  priorityByLanguage: priorityByLang,
  riskTotals,
  matchTypeTotals: matchTotals,
  categoryTotals,
  files: {
    languageTxt: Object.fromEntries(LANGS.map((l) => [l, `${OUT_DIR}/${languageFiles[l]}`])),
    masterCsv: `${OUT_DIR}/Resumora_Negative_Keywords_Master_15000.csv`,
    priorityTxt: Object.fromEntries([50, 250, 1000].map((n) => [String(n), `${OUT_DIR}/Resumora_Priority_Negatives_${n}.txt`])),
    importCsv: Object.fromEntries(
      LANGS.map((l) => [
        l,
        `docs/campaigns/google-ads-negatives/import/Resumora_Negative_Keywords_${l}_GoogleAds_Import.csv`,
      ])
    ),
  },
  googleAdsCompatibility: {
    verifiedOn: '2026-12-21',
    sources: [
      'https://support.google.com/google-ads/answer/6372658?hl=en',
      'https://support.google.com/google-ads/answer/2453983?hl=en',
      'https://support.google.com/google-ads/answer/11396330?hl=en',
      'https://support.google.com/google-ads/answer/10138845?hl=en',
      'https://support.google.com/google-ads/editor/answer/30553?hl=en',
    ],
    limits: {
      accountLevelNegativeKeywordsPerAccount: 1000,
      sharedNegativeKeywordListsPerManagerAccount: 20,
      sharedNegativeKeywordListsPerChildAccount: 20,
      negativeKeywordsPerSharedList: 5000,
      campaignLevelNegativeKeywordsPerCampaign: 10000,
      displayAndVideoCampaignNegativeKeywords: 1000,
      smartCampaignsNegativeKeywordThemes: 'Smart campaigns use negative keyword themes; official help does not state a numeric keyword-theme limit, and negative keyword themes do not match close variants. New campaigns are now Performance Max; existing Smart campaigns can still be managed.',
    },
    recommendation: 'Do not apply all 15,000 to the single Power Resume Builder campaign. Create 3 shared lists (EN/FR/ES, 5,000 each); apply only the language-matched list per language campaign and start with Resumora_Priority_Negatives_50/250/1000 for the CA$2/day budget. Account-level cap is 1,000, so do not use account-level for the full set. Verify whether the campaign is Smart (negative keyword themes only) vs Search/PMax before importing; do not upload automatically.',
  },
  recommendedInitialExclusionList: {
    file: `${OUT_DIR}/Resumora_Priority_Negatives_50.txt`,
    count: 50,
    composition: 'HIGH priority only, Low risk only, balanced across EN/FR/ES and 12 HIGH categories (core base phrases before modifier variants).',
    rationale: 'Strongest high-confidence exclusions for the CA$2/day combined budget; expand to 250 then 1,000 only after search-term evidence.',
  },
};
writeFileSync(join(OUT_DIR, 'Resumora_Negative_Keywords_Validation_Report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log(JSON.stringify(report, null, 2));
