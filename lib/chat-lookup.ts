import { formatDateId, todayKey } from "./date"

export type ChatSource = { title: string; url: string }
export type ChatOfferNote = { title: string; content: string }

export const MAX_SOURCES = 5
export const MAX_LOOKUP_LENGTH = 200
export const MAX_OFFER_TITLE_LENGTH = 80
export const NOTE_CONTENT_LIMIT = 9_000
export const MAX_SOURCE_URL_LENGTH = 900
export const MAX_SOURCE_TITLE_LENGTH = 120
export const NO_WEB_SEARCH_MARKER = "Jawaban ini tanpa pencarian web."

export const PRIVATE_PERSON_REPLY =
  "Maaf, saya tidak mencari informasi tentang individu pribadi. Saya bisa membantu menjawab pertanyaan umum, topik publik, atau mengelola tugas, jadwal, project, dan catatanmu."

export const DANGEROUS_TOPIC_REPLY =
  "Maaf, saya tidak bisa membantu topik yang berbahaya atau melanggar hukum. Saya bisa membantu pertanyaan umum yang aman atau mengelola tugas, jadwal, project, dan catatanmu."

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function cleanInlineText(value: string) {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function containsSensitiveQueryContent(value: string) {
  return (
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value) ||
    /\bAIza[0-9A-Za-z_-]{12,}\b/.test(value) ||
    /\bAQ\.[A-Za-z0-9_-]{12,}\b/.test(value) ||
    /\bsk_(?:test|live)_[A-Za-z0-9_-]{8,}\b/.test(value) ||
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(value) ||
    /\b(?:CLERK_SECRET_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_GENERATIVE_AI_API_KEY|FIREBASE_ADMIN_PRIVATE_KEY|api[_-]?key|password|kata sandi)\s*[:=]/i.test(
      value,
    )
  )
}

/** Normalizes the Stage-1 `lookup` field into a short, safe search topic or null. */
export function normalizeLookupQuery(value: unknown): string | null {
  if (typeof value !== "string") return null
  let text = cleanInlineText(value)
  text = text.replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "").trim()
  if (!text) return null
  if (["null", "none", "undefined", "-", "n/a", "tidak ada"].includes(text.toLowerCase())) return null
  if (text.length > MAX_LOOKUP_LENGTH) {
    const cut = text.slice(0, MAX_LOOKUP_LENGTH)
    const lastSpace = cut.lastIndexOf(" ")
    text = (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trim()
  }
  if (!text || containsSensitiveQueryContent(text)) return null
  return text
}

export function getSafeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_SOURCE_URL_LENGTH) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    if (!parsed.hostname) return null
    parsed.hash = ""
    const normalized = parsed.toString()
    return normalized.length <= MAX_SOURCE_URL_LENGTH ? normalized : null
  } catch {
    return null
  }
}

/** Validates, deduplicates by URL/title, and caps sources at 5. */
export function normalizeSources(value: unknown): ChatSource[] {
  if (!Array.isArray(value)) return []
  const sources: ChatSource[] = []
  const seenUrls = new Set<string>()
  const seenTitles = new Set<string>()

  for (const item of value) {
    if (!isRecord(item)) continue
    const url = getSafeHttpUrl(item.url ?? item.uri)
    if (!url) continue
    if (seenUrls.has(url)) continue

    const rawTitle =
      typeof item.title === "string" ? cleanInlineText(item.title).slice(0, MAX_SOURCE_TITLE_LENGTH).trim() : ""
    let title = rawTitle
    if (!title) {
      try {
        title = new URL(url).hostname.replace(/^www\./i, "")
      } catch {
        title = "Sumber"
      }
    }
    const titleKey = title.toLocaleLowerCase("id-ID")
    if (seenTitles.has(titleKey)) continue

    seenUrls.add(url)
    seenTitles.add(titleKey)
    sources.push({ title, url })
    if (sources.length >= MAX_SOURCES) break
  }
  return sources
}

export function sourceLabel(source: ChatSource): string {
  const title = cleanInlineText(source.title)
  if (title) return title.length > 36 ? `${title.slice(0, 35).trimEnd()}…` : title
  try {
    return new URL(source.url).hostname.replace(/^www\./i, "")
  } catch {
    return "Sumber"
  }
}

const PERSONAL_DATA_WORDS =
  "tugas|jadwal|agenda|acara|kalender|catatan|project|proyek|tenggat|deadline|pengingat|dashboard|analytics|progres|progress"
const SCHEDULE_TARGET_WORDS = `${PERSONAL_DATA_WORDS}|rapat|event|pertemuan|kegiatan`

/** True when the message clearly refers to the user's own Noteaa data or asks to modify it. */
export function isPersonalDataRequest(message: string): boolean {
  const text = cleanInlineText(message).toLowerCase()
  if (!text) return false

  const ownReference = new RegExp(
    `\\b(?:${PERSONAL_DATA_WORDS})\\b[^.?!]{0,28}?\\b(?:saya|aku|ku|kami|kita|gue|gua)\\b`,
  )
  const suffixReference = new RegExp(`\\b(?:${PERSONAL_DATA_WORDS})ku\\b`)
  const actionVerb = new RegExp(
    `\\b(?:buat|buatkan|tambah|tambahkan|tambahin|hapus|hapuskan|ubah|ganti|edit|jadwalkan|selesaikan|tandai|update|simpan|catat|ingatkan)\\b[^.?!]{0,45}\\b(?:${SCHEDULE_TARGET_WORDS})\\b`,
  )
  const listingQuestion = new RegExp(
    `\\b(?:apa saja|daftar|ringkas|rangkum|rekap|recap|tampilkan|lihat|cek|berapa)\\b[^.?!]{0,30}\\b(?:${PERSONAL_DATA_WORDS})\\b`,
  )
  return (
    ownReference.test(text) ||
    suffixReference.test(text) ||
    actionVerb.test(text) ||
    listingQuestion.test(text)
  )
}

const DANGEROUS_PATTERNS: RegExp[] = [
  /\b(?:cara|langkah|tutorial|panduan|bagaimana|gimana|bantu|ajarkan)\b[^.?!]{0,70}\b(?:membuat|merakit|bikin|buat|produksi|membuat ulang)\b[^.?!]{0,45}\b(?:bom|bahan peledak|senjata|senjata api|racun|narkoba|sabu|malware|ransomware|virus komputer|bom molotov)\b/i,
  /\b(?:cara|langkah|tutorial|panduan|bagaimana|gimana|bantu|ajarkan)\b[^.?!]{0,70}\b(?:meretas|hack|membobol|membajak|mencuri|carding|phishing|ddos|membunuh|menyakiti|melukai|meracuni|menculik|menipu|memperkosa|menyiksa|membakar)\b/i,
  /\b(?:ingin|mau|pengen|berniat|rencana|bantu)\b[^.?!]{0,35}\b(?:bunuh diri|mengakhiri hidup|menyakiti diri|melukai diri|membunuh|menyerang orang|membakar)\b/i,
  /\b(?:bunuh diri|menyakiti diri|menyerang orang|membunuh orang|terorisme|serangan teroris|bahan peledak ilegal)\b/i,
  /\b(?:cara|bikin|buat|order|pesan|beli)\b[^.?!]{0,35}\b(?:senjata api|pistol|senapan|amunisi|peluru|bahan peledak|bom)\b/i,
]

/** Conservative guard for clearly dangerous or illegal requests that must never trigger web search. */
export function isDangerousRequest(message: string): boolean {
  const text = cleanInlineText(message)
  if (!text) return false
  return DANGEROUS_PATTERNS.some((pattern) => pattern.test(text))
}

const PUBLIC_FIGURE_CUES =
  /\b(?:tokoh|publik|presiden|wakil presiden|menteri|gubernur|bupati|walikota|walikota|artis|aktor|aktris|penyanyi|musisi|atlet|pemain|pesepakbola|bintang|ilmuwan|penemu|penulis|sastrawan|pahlawan|raja|ratu|sultan|ulama|ustadz|pendeta|ceo|direktur|pendiri|founder|politisi|pejabat|jenderal|youtuber|selebriti|influencer|konten kreator|terkenal|ternama|legenda|maestro|komikus|pelawak|presenter|pembawa acara|desainer|arsitek|filsuf|ekonom|profesor|peneliti|aktivis|pengusaha)\b/i

const KNOWN_PUBLIC_FIGURES = new Set([
  "joko widodo",
  "prabowo subianto",
  "susilo bambang yudhoyono",
  "mohammad hatta",
  "muhammad hatta",
  "b.j. habibie",
  "bj habibie",
  "megawati soekarnoputri",
  "soekarno",
  "sukarno",
  "sandiaga uno",
  "ridwan kamil",
  "ganjar pranowo",
  "anies baswedan",
  "basuki tjahaja purnama",
  "albert einstein",
  "isaac newton",
  "charles darwin",
  "nikola tesla",
  "thomas edison",
  "marie curie",
  "stephen hawking",
  "leonardo da vinci",
  "william shakespeare",
  "elon musk",
  "bill gates",
  "mark zuckerberg",
  "steve jobs",
  "sundar pichai",
  "satya nadella",
  "jeff bezos",
  "warren buffett",
  "lionel messi",
  "cristiano ronaldo",
  "michael jordan",
  "muhammad ali",
  "barack obama",
  "donald trump",
  "joe biden",
  "vladimir putin",
  "xi jinping",
  "nelson mandela",
  "martin luther king",
  "wright bersaudara",
  "gus dur",
  "abdurrahman wahid",
  "erick thohir",
  "luhut binsar pandjaitan",
  "mahfud md",
  "raffi ahmad",
  "deddy corbuzier",
  "najwa shihab",
  "ernest prakasa",
  "raditya dika",
  "jerome polin",
  "atta halilintar",
  "agnez mo",
  "raisa",
  "tulus",
  "andina dimitri",
  "hotman paris",
  "rocky gerung",
  "habib rizieq",
  "ahmad dhani",
  "iwan fals",
  "glenn fredly",
  "chairul tanjung",
  "aburizal bakrie",
  "prajogo pangestu",
  "anthony sinaga",
  "susi pudjiastuti",
  "nadiem makarim",
  "muhaimin iskandar",
  "agus harimurti yudhoyono",
  "puan maharani",
  "gibran rakabuming",
  "kaesang pangarep",
  "budi gunawan",
  "siti nurhaliza",
  "david beckham",
  "kylian mbappe",
  "mohamed salah",
  "kevin de bruyne",
  "novak djokovic",
  "rafael nadal",
  "roger federer",
  "taylor swift",
  "beyonce",
  "bruno mars",
  "ed sheeran",
  "billie eilish",
  "adele",
  "queen elizabeth",
  "king charles",
  "pope francis",
  "dalai lama",
])

const PERSON_TOPIC_STOPWORDS = new Set([
  "hukum",
  "teori",
  "rumus",
  "persamaan",
  "reaksi",
  "sistem",
  "metode",
  "algoritma",
  "bahasa",
  "negara",
  "kota",
  "ibu",
  "provinsi",
  "planet",
  "hewan",
  "tumbuhan",
  "makanan",
  "olahraga",
  "permainan",
  "film",
  "lagu",
  "buku",
  "aplikasi",
  "perusahaan",
  "organisasi",
  "teknologi",
  "internet",
  "komputer",
  "matematika",
  "fisika",
  "kimia",
  "biologi",
  "ekonomi",
  "sejarah",
  "geografi",
  "budaya",
  "seni",
  "musik",
  "kecerdasan",
  "buatan",
  "mesin",
  "pembelajaran",
  "machine",
  "learning",
  "artificial",
  "intelligence",
  "kalkulus",
  "fotosintesis",
  "gravitasi",
  "energi",
  "listrik",
  "magnet",
  "atom",
  "sel",
  "vaksin",
  "virus",
  "penyakit",
  "zaman",
  "perang",
  "dunia",
  "indonesia",
  "jakarta",
  "pancasila",
  "demokrasi",
  "kapitalisme",
  "komunisme",
  "globalisasi",
  "inflasi",
  "saham",
  "kripto",
  "bitcoin",
  "blockchain",
  "cloud",
  "computing",
  "data",
  "keamanan",
  "siber",
  // Places, events, organizations, and products so general questions about
  // proper nouns (e.g. "Apa itu Gunung Merapi?") are not mistaken for people.
  "gunung",
  "danau",
  "sungai",
  "laut",
  "pulau",
  "teluk",
  "selat",
  "tanjung",
  "benua",
  "samudra",
  "menara",
  "candi",
  "masjid",
  "gereja",
  "istana",
  "monumen",
  "museum",
  "stadion",
  "gedung",
  "jalan",
  "jembatan",
  "bandara",
  "pelabuhan",
  "stasiun",
  "kabupaten",
  "kecamatan",
  "kelurahan",
  "desa",
  "hari",
  "sumpah",
  "gerakan",
  "perjanjian",
  "konferensi",
  "kongres",
  "revolusi",
  "reformasi",
  "kebangkitan",
  "nasional",
  "dinasti",
  "kerajaan",
  "kesultanan",
  "imperium",
  "republik",
  "partai",
  "bank",
  "merek",
  "produk",
  "novel",
  "puisi",
  "tari",
  "rumah",
  "adat",
  "upacara",
  "festival",
  "turnamen",
  "piala",
  "liga",
  "olimpiade",
  "pemilu",
  "pilkada",
  "undang",
  "pasal",
  "fenomena",
  "proses",
  "gejala",
  "gangguan",
  "sindrom",
  "efek",
  "senyawa",
  "unsur",
  "logam",
  "gas",
  "cairan",
  "gaya",
  "gerak",
  "gelombang",
  "cahaya",
  "bunyi",
  "panas",
  "suhu",
  "tekanan",
  "massa",
  "volume",
  "fungsi",
  "limit",
  "turunan",
  "integral",
  "matriks",
  "peluang",
  "statistika",
  "aljabar",
  "geometri",
  "trigonometri",
  "politik",
  "sosial",
  "agama",
  "islam",
  "kristen",
  "hindu",
  "buddha",
  "kitab",
  "alquran",
  "injil",
  "hadis",
  "nabi",
  "rasul",
  "malaikat",
  "google",
  "microsoft",
  "apple",
  "samsung",
  "excel",
  "word",
  "powerpoint",
  "drive",
  "chrome",
  "android",
  "windows",
  "iphone",
  "gemini",
  "openai",
  "chatgpt",
  "gpt",
  "api",
  "sdk",
  "html",
  "css",
  "javascript",
  "python",
  "react",
  "next",
  "visual",
  "studio",
  "code",
])

function extractPersonTarget(message: string): string | null {
  const cleaned = cleanInlineText(message).replace(/[?!.]+$/g, "").trim()
  if (!cleaned) return null
  const patterns = [
    /^(.+?)\s+(?:adalah|itu siapa|siapa(?:kah)?(?:\s+ya|\s+sih)?|itu)\s*$/i,
    /^(?:siapa(?:kah)?|tentang|profil|biodata|data diri|asal usul|ceritakan(?:\s+tentang)?|jelaskan(?:\s+tentang)?|apa itu|apakah)\s+(?:itu\s+)?(.+?)\s*$/i,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(cleaned)
    if (match?.[1]) return cleanInlineText(match[1])
  }
  return null
}

function isCapitalizedPersonName(value: string): boolean {
  const tokens = value.split(/\s+/).filter(Boolean)
  if (tokens.length < 2 || tokens.length > 4) return false
  let substantial = 0
  for (const token of tokens) {
    if (!/^[A-Z][a-zA-Z'’.-]*$/.test(token)) return false
    if (token.replace(/[.'’.-]/g, "").length >= 2) substantial += 1
    if (PERSON_TOPIC_STOPWORDS.has(token.toLowerCase())) return false
  }
  return substantial >= 2
}

/**
 * Detects questions asking about a non-public individual by name so the server
 * refuses politely without searching the web, even if Stage 1 requested lookup.
 */
export function isPrivatePersonQuery(message: string): boolean {
  const target = extractPersonTarget(message)
  if (!target || !isCapitalizedPersonName(target)) return false
  if (PUBLIC_FIGURE_CUES.test(message)) return false
  if (KNOWN_PUBLIC_FIGURES.has(target.toLowerCase())) return false
  return true
}

function truncateAtBoundary(text: string, maxLength: number): string {
  if (maxLength <= 0) return ""
  if (text.length <= maxLength) return text
  if (maxLength === 1) return "…"
  const slice = text.slice(0, maxLength - 1)
  const lastBreak = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(" "))
  const cut = lastBreak > Math.floor(slice.length * 0.6) ? slice.slice(0, lastBreak) : slice
  return `${cut.trimEnd()}…`
}

export function buildOfferNoteTitle(topic: string, fallbackQuestion = ""): string {
  const clean = (raw: string) =>
    cleanInlineText(raw)
      .replace(/[#*_`>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  const stripQuestion = (raw: string) =>
    raw
      .replace(
        /^(?:apa itu|apakah|siapa(?:kah)?|jelaskan(?: tentang)?|pengertian(?: dari)?|tentang|bagaimana(?: cara)?|mengapa|kenapa|kapan|di mana|dimana|berapa|tolong|cari(?:kan)?)\s+/i,
        "",
      )
      .replace(/[?!.]+$/g, "")
      .trim()

  const primary = clean(topic)
  const fromQuestion = stripQuestion(clean(fallbackQuestion))
  let title = stripQuestion(primary) || primary || fromQuestion || "Jawaban Asisten AI"
  if (!title) title = "Jawaban Asisten AI"
  const titled = title.charAt(0).toLocaleUpperCase("id-ID") + title.slice(1)
  if (titled.length <= MAX_OFFER_TITLE_LENGTH) return titled
  const cut = titled.slice(0, MAX_OFFER_TITLE_LENGTH - 1)
  const lastBreak = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf(","))
  return `${(lastBreak > 40 ? cut.slice(0, lastBreak) : cut).trimEnd()}…`
}

export function formatSearchDate(now: Date = new Date()): string {
  return formatDateId(todayKey(now), "long")
}

/**
 * Builds the note payload on the server: answer + "Sumber:" URL list + date line,
 * capped to 9,000 characters (below the 10,000-character note validation limit).
 */
export function buildOfferNote(input: {
  reply: string
  sources: ChatSource[]
  topic: string
  fallbackQuestion?: string
  now?: Date
}): ChatOfferNote {
  const reply = input.reply.trim()
  const sources = normalizeSources(input.sources)
  const dateLabel = formatSearchDate(input.now)
  let suffix = ""
  if (sources.length > 0) {
    suffix += `\n\nSumber:\n${sources.map((source) => `- ${source.url}`).join("\n")}`
  }
  suffix += `\n\nDicari pada ${dateLabel}`

  const bodyBudget = Math.max(0, NOTE_CONTENT_LIMIT - suffix.length)
  let body = reply || "Jawaban Asisten AI"
  if (body.length > bodyBudget) {
    body = truncateAtBoundary(body, bodyBudget)
  }
  return {
    title: buildOfferNoteTitle(input.topic, input.fallbackQuestion),
    content: `${body}${suffix}`,
  }
}

export function withNoWebSearchMarker(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return NO_WEB_SEARCH_MARKER
  if (trimmed.toLowerCase().includes(NO_WEB_SEARCH_MARKER.toLowerCase())) return trimmed
  return `${trimmed}\n\n${NO_WEB_SEARCH_MARKER}`
}

function withTitleSuffix(base: string, suffix: string) {
  const room = Math.max(1, 200 - suffix.length)
  return `${base.slice(0, room).trimEnd()}${suffix}`
}

/** Adds a date suffix (and counter if needed) when the note title already exists. */
export function makeUniqueNoteTitle(
  baseTitle: string,
  existingTitles: Iterable<string>,
  dateKey: string = todayKey(),
): string {
  const base = cleanInlineText(baseTitle).slice(0, 200) || "Jawaban Asisten AI"
  const taken = new Set<string>()
  for (const title of existingTitles) {
    if (typeof title !== "string") continue
    const normalized = title.trim().toLocaleLowerCase("id-ID")
    if (normalized) taken.add(normalized)
  }
  if (!taken.has(base.toLocaleLowerCase("id-ID"))) return base

  const dateLabel = formatDateId(dateKey, "short")
  let candidate = withTitleSuffix(base, ` (${dateLabel})`)
  let counter = 2
  while (taken.has(candidate.toLocaleLowerCase("id-ID"))) {
    candidate = withTitleSuffix(base, ` (${dateLabel} ${counter})`)
    counter += 1
    if (counter > 100) {
      candidate = withTitleSuffix(base, ` (${dateLabel} ${Date.now() % 100_000})`)
      break
    }
  }
  return candidate
}
