// The event page in other languages: its own fixed words come from this file, the organizer's words from what they typed. Pure.

export const PAGE_LANGUAGES = [
  { locale: "en-GB", name: "English", native: "English" },
  { locale: "es-ES", name: "Spanish", native: "Español" },
  { locale: "fr-FR", name: "French", native: "Français" },
  { locale: "de-DE", name: "German", native: "Deutsch" },
  { locale: "it-IT", name: "Italian", native: "Italiano" },
  { locale: "pt-BR", name: "Portuguese", native: "Português" },
  { locale: "nl-NL", name: "Dutch", native: "Nederlands" },
  { locale: "ja-JP", name: "Japanese", native: "日本語" },
];

const COLUMNS = ["es", "fr", "de", "it", "pt", "nl", "ja"];
const ROWS = {
  "Get tickets": ["Comprar entradas", "Obtenir des billets", "Tickets sichern", "Acquista biglietti", "Comprar ingressos", "Tickets kopen", "チケットを購入"],
  Register: ["Inscribirse", "S'inscrire", "Anmelden", "Iscriviti", "Inscrever-se", "Aanmelden", "申し込む"],
  "Request to join": ["Solicitar plaza", "Demander à participer", "Teilnahme anfragen", "Richiedi di partecipare", "Pedir para participar", "Deelname aanvragen", "参加を申請"],
  RSVP: ["Confirmar asistencia", "Répondre à l'invitation", "Zusagen", "Conferma partecipazione", "Confirmar presença", "Laat weten of je komt", "出欠を回答"],
  "Join the waitlist": ["Unirse a la lista de espera", "Rejoindre la liste d'attente", "Auf die Warteliste", "Entra in lista d'attesa", "Entrar na lista de espera", "Op de wachtlijst", "キャンセル待ちに登録"],
  "Sold out": ["Agotado", "Complet", "Ausverkauft", "Esaurito", "Esgotado", "Uitverkocht", "完売"],
  "Join Waitlist": ["Lista de espera", "Liste d'attente", "Warteliste", "Lista d'attesa", "Lista de espera", "Wachtlijst", "キャンセル待ち"],
  "Sales closed": ["Venta cerrada", "Ventes terminées", "Verkauf beendet", "Vendite chiuse", "Vendas encerradas", "Verkoop gesloten", "販売終了"],
  "Not on sale yet": ["Aún no está a la venta", "Pas encore en vente", "Noch nicht im Verkauf", "Non ancora in vendita", "Ainda não está à venda", "Nog niet te koop", "販売開始前"],
  "On sale {date}": ["A la venta: {date}", "En vente : {date}", "Verkaufsstart: {date}", "In vendita: {date}", "À venda: {date}", "Te koop: {date}", "販売開始：{date}"],
  "No limit": ["Sin límite", "Sans limite", "Ohne Begrenzung", "Nessun limite", "Sem limite", "Geen limiet", "制限なし"],
  "a night": ["por noche", "par nuit", "pro Nacht", "a notte", "por noite", "per nacht", "1泊"],
  "View event": ["Ver evento", "Voir l'événement", "Event ansehen", "Vedi evento", "Ver evento", "Bekijk evenement", "イベントを見る"],
  "Fully booked": ["Completo", "Complet", "Ausgebucht", "Al completo", "Lotado", "Volgeboekt", "満席"],
  Free: ["Gratis", "Gratuit", "Kostenlos", "Gratis", "Grátis", "Gratis", "無料"],
  "From {price}": ["Desde {price}", "À partir de {price}", "Ab {price}", "Da {price}", "A partir de {price}", "Vanaf {price}", "{price}から"],
  "Add to calendar": ["Añadir al calendario", "Ajouter au calendrier", "Zum Kalender", "Aggiungi al calendario", "Adicionar ao calendário", "Aan agenda toevoegen", "カレンダーに追加"],
  Videos: ["Vídeos", "Vidéos", "Videos", "Video", "Vídeos", "Video's", "動画"],
  Share: ["Compartir", "Partager", "Teilen", "Condividi", "Compartilhar", "Delen", "共有"],
  Date: ["Fecha", "Date", "Datum", "Data", "Data", "Datum", "日付"],
  Time: ["Hora", "Heure", "Uhrzeit", "Ora", "Horário", "Tijd", "時間"],
  Venue: ["Lugar", "Lieu", "Ort", "Luogo", "Local", "Locatie", "会場"],
  Room: ["Sala", "Salle", "Raum", "Sala", "Sala", "Zaal", "部屋"],
  Tickets: ["Entradas", "Billets", "Tickets", "Biglietti", "Ingressos", "Tickets", "チケット"],
  Format: ["Formato", "Format", "Format", "Formato", "Formato", "Vorm", "形式"],
  Capacity: ["Aforo", "Capacité", "Kapazität", "Capienza", "Capacidade", "Capaciteit", "定員"],
  Language: ["Idioma", "Langue", "Sprache", "Lingua", "Idioma", "Taal", "言語"],
  "In-person": ["Presencial", "Sur place", "Vor Ort", "In presenza", "Presencial", "Op locatie", "会場開催"],
  Online: ["En línea", "En ligne", "Online", "Online", "Online", "Online", "オンライン"],
  Hybrid: ["Híbrido", "Hybride", "Hybrid", "Ibrido", "Híbrido", "Hybride", "ハイブリッド"],
  "Date to be announced": ["Fecha por anunciar", "Date à venir", "Termin folgt", "Data da annunciare", "Data a confirmar", "Datum volgt", "日程は後日発表"],
  "Venue to be announced": ["Lugar por anunciar", "Lieu à venir", "Ort folgt", "Luogo da annunciare", "Local a confirmar", "Locatie volgt", "会場は後日発表"],
  "Doors open {time}": ["Apertura de puertas: {time}", "Ouverture des portes : {time}", "Einlass ab {time}", "Apertura porte: {time}", "Abertura das portas: {time}", "Deuren open: {time}", "開場 {time}"],
  "{time} your time": ["{time} en tu zona horaria", "{time} chez vous", "{time} in deiner Zeitzone", "{time} nel tuo fuso orario", "{time} no seu fuso horário", "{time} in jouw tijdzone", "現地時間 {time}"],
  "Hosted by": ["Organiza", "Organisé par", "Veranstaltet von", "Organizzato da", "Organizado por", "Georganiseerd door", "主催"],
  "Co-host": ["Coorganiza", "Coorganisateur", "Mitveranstalter", "Co-organizzatore", "Coorganizador", "Medeorganisator", "共催"],
  "{n} tickets remaining": ["Quedan {n} entradas", "{n} billets restants", "Noch {n} Tickets", "{n} biglietti rimasti", "Restam {n} ingressos", "Nog {n} tickets", "残り{n}枚"],
  "{n} places left": ["Quedan {n} plazas", "{n} places restantes", "Noch {n} Plätze", "{n} posti rimasti", "Restam {n} vagas", "Nog {n} plekken", "残り{n}名"],
  "Tickets available": ["Entradas disponibles", "Billets disponibles", "Tickets verfügbar", "Biglietti disponibili", "Ingressos disponíveis", "Tickets beschikbaar", "販売中"],
  "Places available": ["Plazas disponibles", "Places disponibles", "Plätze verfügbar", "Posti disponibili", "Vagas disponíveis", "Plekken beschikbaar", "空席あり"],
  "{n} going": ["{n} asistirán", "{n} participants", "{n} Zusagen", "{n} partecipanti", "{n} confirmados", "{n} komen", "{n}人が参加"],
  "{n} maybe": ["{n} quizá", "{n} peut-être", "{n} vielleicht", "{n} forse", "{n} talvez", "{n} misschien", "{n}人が未定"],
  "Refund policy": ["Política de reembolso", "Conditions de remboursement", "Erstattung", "Politica di rimborso", "Política de reembolso", "Terugbetaling", "返金ポリシー"],
  "Contact the organizer": ["Contactar con la organización", "Contacter l'organisateur", "Veranstalter kontaktieren", "Contatta l'organizzatore", "Falar com a organização", "Neem contact op met de organisator", "主催者に連絡"],
  "About this event": ["Sobre el evento", "À propos de l'événement", "Über das Event", "Informazioni sull'evento", "Sobre o evento", "Over dit evenement", "イベントについて"],
  "What to expect": ["Qué esperar", "Au programme", "Das erwartet dich", "Cosa aspettarsi", "O que esperar", "Wat je kunt verwachten", "見どころ"],
  Schedule: ["Programa", "Programme", "Programm", "Programma", "Programação", "Programma", "スケジュール"],
  Location: ["Ubicación", "Lieu", "Ort", "Dove", "Local", "Locatie", "アクセス"],
  "Who's going": ["Quién va", "Qui participe", "Wer kommt", "Chi partecipa", "Quem vai", "Wie er komt", "参加者"],
  Guests: ["Invitados", "Invités", "Gäste", "Ospiti", "Convidados", "Gasten", "ゲスト"],
  Speakers: ["Ponentes", "Intervenants", "Sprecher", "Relatori", "Palestrantes", "Sprekers", "登壇者"],
  "Watch on demand": ["Ver cuando quieras", "À voir à la demande", "Auf Abruf ansehen", "Guarda quando vuoi", "Assista quando quiser", "Bekijk wanneer je wilt", "オンデマンド動画"],
  "Where to stay": ["Dónde alojarse", "Où dormir", "Unterkunft und Anreise", "Dove dormire", "Onde ficar", "Overnachten en reizen", "宿泊・交通"],
  Book: ["Reservar", "Réserver", "Buchen", "Prenota", "Reservar", "Boeken", "予約"],
  "Frequently Asked Questions": ["Preguntas frecuentes", "Questions fréquentes", "Häufige Fragen", "Domande frequenti", "Perguntas frequentes", "Veelgestelde vragen", "よくある質問"],
  "Select ticket": ["Elige tu entrada", "Choisissez votre billet", "Ticket wählen", "Scegli il biglietto", "Escolha o ingresso", "Kies je ticket", "チケットを選択"],
  "Good To Know": ["Información útil", "Bon à savoir", "Gut zu wissen", "Buono a sapersi", "Bom saber", "Goed om te weten", "基本情報"],
  "At registration": ["Al inscribirse", "À l'inscription", "Bei der Anmeldung", "All'iscrizione", "Na inscrição", "Bij aanmelding", "申込時の質問"],
  "Dietary & Accessibility": ["Alimentación y accesibilidad", "Alimentation et accessibilité", "Ernährung und Barrierefreiheit", "Alimentazione e accessibilità", "Alimentação e acessibilidade", "Dieet en toegankelijkheid", "食事・アクセシビリティ"],
  "Have an access code?": ["¿Tienes un código de acceso?", "Vous avez un code d'accès ?", "Zugangscode vorhanden?", "Hai un codice di accesso?", "Tem um código de acesso?", "Heb je een toegangscode?", "アクセスコードをお持ちですか？"],
  Today: ["Hoy", "Aujourd'hui", "Heute", "Oggi", "Hoje", "Vandaag", "本日"],
  Tomorrow: ["Mañana", "Demain", "Morgen", "Domani", "Amanhã", "Morgen", "明日"],
  "In {n} days": ["En {n} días", "Dans {n} jours", "In {n} Tagen", "Tra {n} giorni", "Em {n} dias", "Over {n} dagen", "{n}日後"],
  "Happening now": ["En curso", "En cours", "Läuft gerade", "In corso", "Acontecendo agora", "Nu bezig", "開催中"],
  "Past event": ["Evento finalizado", "Événement passé", "Vergangenes Event", "Evento passato", "Evento encerrado", "Afgelopen evenement", "終了したイベント"],
};
export const PAGE_TEXT_KEYS = Object.keys(ROWS);
const TABLE = Object.fromEntries(COLUMNS.map((lang, i) => [lang, Object.fromEntries(Object.entries(ROWS).map(([key, row]) => [key.toLowerCase(), row[i]]))]));

const lang = (locale) => String(locale || "").slice(0, 2).toLowerCase();
const list = (value) => (Array.isArray(value) ? value : []);

const ON_SALE = /^on sale (?!\{)(.+)$/i;

// The page's own word in the event's language, however it's capitalised; anything without a translation stays as written.
export function pageText(event, text, vars = {}) {
  const table = TABLE[lang(event?.locale)];
  if (table && ON_SALE.test(text)) return table["on sale {date}"].replace("{date}", () => ON_SALE.exec(text)[1]);
  const found = table?.[String(text).toLowerCase()] ?? String(text ?? "");
  return found.replace(/\{(\w+)\}/g, (whole, key) => (vars[key] == null ? whole : String(vars[key])));
}

// The languages an event's page can be read in, its default first.
export function eventLanguages(event) {
  const known = list(event?.languages).filter((l) => l?.locale && PAGE_LANGUAGES.some((p) => lang(p.locale) === lang(l.locale)));
  const main = known.find((l) => l.isDefault) || known[0] || PAGE_LANGUAGES[0];
  return [main, ...known.filter((l) => lang(l.locale) !== lang(main.locale))].map((l) => ({ ...PAGE_LANGUAGES.find((p) => lang(p.locale) === lang(l.locale)), isDefault: l === main }));
}

// The same list as an event stores it.
export const storedLanguages = (languages) => languages.map(({ locale, name, isDefault }) => ({ id: locale, locale, name, isDefault: Boolean(isDefault) }));

// What an organizer can translate: single texts, and lists matched by each item's id.
export const TRANSLATED_FIELDS = ["name", "summary", "description"];
export const TRANSLATED_LISTS = {
  faq: ["q", "a"],
  schedule: ["title", "description"],
  highlights: ["title", "detail"],
};

// The event as a reader of `locale` sees it. Missing translations keep the organizer's original words.
export function localizeEvent(event, locale) {
  const languages = eventLanguages(event);
  const chosen = languages.find((l) => lang(l.locale) === lang(locale)) || languages[0];
  const words = event?.translations?.[chosen.locale];
  const out = { ...event, locale: chosen.locale };
  if (chosen.isDefault || !words || typeof words !== "object") return out;
  for (const field of TRANSLATED_FIELDS) if (String(words[field] || "").trim()) out[field] = words[field];
  for (const [field, keys] of Object.entries(TRANSLATED_LISTS)) {
    const items = words[field];
    if (!items || typeof items !== "object" || !Array.isArray(event[field])) continue;
    out[field] = event[field].map((item) => {
      const typed = items[item?.id];
      if (!typed) return item;
      return { ...item, ...Object.fromEntries(keys.filter((key) => String(typed[key] || "").trim()).map((key) => [key, typed[key]])) };
    });
  }
  return out;
}

// How much of the organizer's own text has a translation: { done, total }.
export function translationProgress(event, locale) {
  const words = event?.translations?.[locale] || {};
  let done = 0;
  let total = 0;
  const count = (source, typed) => {
    if (!String(source || "").trim()) return;
    total += 1;
    if (String(typed || "").trim()) done += 1;
  };
  for (const field of TRANSLATED_FIELDS) count(event?.[field], words[field]);
  for (const [field, keys] of Object.entries(TRANSLATED_LISTS)) {
    for (const item of list(event?.[field])) for (const key of keys) count(item?.[key], words[field]?.[item?.id]?.[key]);
  }
  return { done, total };
}
