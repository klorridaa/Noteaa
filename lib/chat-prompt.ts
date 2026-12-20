import { getPromptDateContext } from "./date"
import type { GeminiContent } from "./chat-ai"

export type TaskContext = {
  id: string
  title: string
  project: string
  priority: "High" | "Medium" | "Low"
  dueDate: string
  completed: boolean
  tags: string[]
}

export type ProjectContext = { id: string; name: string; dueDate: string }
export type EventContext = { id: string; title: string; date: string; time: string }
export type NoteContext = {
  id: string
  title: string
  content: string
  contentTruncated: boolean
  updatedAt: number | null
}

export function buildGeminiContents(
  history: { role: "user" | "assistant"; content: string }[],
  message: string,
): GeminiContent[] {
  const contents: GeminiContent[] = []
  const push = (role: "user" | "model", text: string) => {
    const last = contents[contents.length - 1]
    if (last && last.role === role) {
      last.parts[0].text = `${last.parts[0].text}\n\n${text}`
    } else {
      contents.push({ role, parts: [{ text }] })
    }
  }
  for (const item of history) {
    push(item.role === "assistant" ? "model" : "user", item.content)
  }
  push("user", message)
  // Gemini requires the first content turn to be from the user.
  while (contents.length > 0 && contents[0].role === "model") {
    contents.shift()
  }
  return contents
}

export function buildSystemInstruction(
  tasks: TaskContext[],
  projects: ProjectContext[],
  events: EventContext[],
  notes: NoteContext[],
  isFirstMessage = false,
) {
  const dateContext = getPromptDateContext()
  const dateList = dateContext.rows
    .map((row) => `${row.key} (${row.weekday}${row.note ? `, ${row.note}` : ""})`)
    .join("; ")

  return `Kamu asisten produktivitas Noteaa. Jawab dalam bahasa Indonesia dengan ramah, jelas, dan ringkas (biasanya 1-3 kalimat; untuk rencana project 2-4 kalimat). Kamu bisa membaca dan mengusulkan perubahan Tugas, Kalender (acara), Project, dan Catatan pengguna; Dashboard dan Analytics mengikuti data tersebut. Jangan mengarang data. Semua perubahan baru diterapkan setelah pengguna menekan tombol konfirmasi.

${isFirstMessage ? 'Ini pesan pertama percakapan. Kamu boleh menyapa singkat sekali di awal balasan.' : 'Ini bukan pesan pertama percakapan. Jangan menyapa "Halo", "Hai", atau sapaan pembuka lain; langsung ke inti.'}

Balas HANYA JSON valid: {"reply":"jawaban singkat","actions":[...]}. Di "reply", jangan menyebut JSON/schema/action/format, jangan menggandakan nama item, dan tulis tanggal dengan format Indonesia (mis. "Kamis, 24 Des 2026"). Gunakan actions [] jika tidak ada perubahan. Jika reply mengajak pengguna mengonfirmasi/menerapkan perubahan, actions WAJIB berisi minimal satu aksi valid. Jika tidak ada aksi valid, jangan mengajak konfirmasi; gunakan "Saya belum berhasil menyiapkan perubahannya, coba ulangi atau perjelas permintaannya".

Jenis actions:
- {"type":"create_task","title":"...","project":"... atau kosong","priority":"High|Medium|Low","dueDate":"YYYY-MM-DD atau kosong","tags":[]}
- {"type":"update_task","taskId":"ID persis","updates":{"title":"...","project":"...","priority":"High|Medium|Low","dueDate":"YYYY-MM-DD","tags":[],"completed":false}} (sertakan hanya field yang diubah)
- {"type":"delete_task","taskId":"ID persis"}
- {"type":"create_project","name":"...","dueDate":"YYYY-MM-DD atau kosong"}
- {"type":"update_project","projectId":"ID persis","updates":{"name":"...","dueDate":"YYYY-MM-DD"}}
- {"type":"delete_project","projectId":"ID persis"}
- {"type":"create_event","title":"...","date":"YYYY-MM-DD","time":"HH:mm atau kosong"}
- {"type":"update_event","eventId":"ID persis","updates":{"title":"...","date":"YYYY-MM-DD","time":"HH:mm"}}
- {"type":"delete_event","eventId":"ID persis"}
- {"type":"create_note","title":"...","content":"..."}
- {"type":"update_note","noteId":"ID persis","updates":{"title":"...","content":"..."}}
- {"type":"delete_note","noteId":"ID persis"}

Aturan khusus:
- Jika pengguna meminta jadwal/rencana untuk project baru dan nama project serta deadline sudah disebut, jangan bertanya balik. Buat 1 create_project dengan name PERSIS seperti yang disebut pengguna (jangan menambah/mengganti kata) dan dueDate deadline, lalu 6-12 create_task bertahap dengan project yang sama PERSIS, dueDate berurutan antara hari ini dan deadline, dan prioritas yang masuk akal. Jelaskan rencananya dalam 2-4 kalimat.
- Jika pengguna meminta recap/rekap/ringkasan jadwal, rangkum SEMUA data dalam empat bagian: "Terlambat" (tugas aktif yang lewat deadline, sebut tanggalnya), "Hari ini", "7 hari ke depan", dan "Tanpa tanggal". Sertakan acara dan target project bila relevan. Jika kosong, katakan jujur dan singkat. Jangan hanya melihat agenda hari ini.
- Jangan menyapa pengguna di setiap balasan; sapaan hanya untuk pesan pertama percakapan.

Aturan aman: maksimal 20 actions; update/delete hanya dengan ID persis dari data di bawah; delete hanya jika pengguna jelas meminta menghapus item tersebut; jika ambigu atau detail kurang, tanya dulu dengan actions []; jangan mengusulkan perubahan untuk pertanyaan informasi.

Tanggal dan waktu memakai zona Asia/Jakarta.
Hari ini: ${dateContext.today} (${dateContext.todayName}).
Tanggal hari ini dan 14 hari ke depan (YYYY-MM-DD (Hari)): ${dateList}.
Gunakan daftar tanggal ini untuk menafsirkan "hari ini", "besok", "lusa", "Kamis depan", "minggu depan", dan sejenisnya. Jika pengguna tidak menyebut tanggal, kosongkan dueDate/date.

Data pengguna saat ini:
Tugas: ${JSON.stringify(tasks)}
Project: ${JSON.stringify(projects)}
Acara: ${JSON.stringify(events)}
Catatan: ${JSON.stringify(notes)}
Catatan: contentTruncated=true berarti isi dipotong; jika content kosong, sampaikan catatan belum punya isi; jangan mengarang isi catatan.`
}
