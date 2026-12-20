"use client"

import Link from "next/link"
import { Bot, Command, HelpCircle, Keyboard, Plus } from "lucide-react"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Card } from "@/components/ui/card"

const faqs = [
  {
    value: "quick-add",
    question: "Bagaimana cara menambah tugas, catatan, atau acara dengan cepat?",
    answer:
      "Setiap halaman punya satu tombol tambah melayang di kanan bawah yang sesuai konteks halaman: Tambah tugas di Tugas/Dashboard, Tambah acara di Kalender, Tambah catatan di Catatan, dan Tambah project di Project. Tombol itu langsung membuka formulir tambah yang sesuai.",
  },
  {
    value: "edit-delete",
    question: "Bagaimana cara mengedit atau menghapus data?",
    answer:
      "Setiap kartu tugas, catatan, acara, dan project memiliki tombol pensil untuk mengedit dan tombol tempat sampah untuk menghapus. Sebelum menghapus, Noteaa selalu meminta konfirmasi agar data tidak terhapus tanpa sengaja.",
  },
  {
    value: "project-progress",
    question: "Bagaimana progres project dihitung?",
    answer:
      "Progres project dihitung otomatis dari tugas yang memakai nama project yang sama (tidak peka huruf besar-kecil). Contohnya, tugas dengan project \"Website\" akan masuk ke project \"Website\". Menghapus project tidak menghapus tugas-tugasnya.",
  },
  {
    value: "ai-assistant",
    question: "Apa yang bisa dilakukan Asisten AI?",
    answer:
      "Asisten AI bisa menjawab pertanyaan tentang datamu dan mengusulkan perubahan pada tugas, project, acara, serta catatan. Setiap usulan perubahan muncul sebagai kartu konfirmasi berisi ringkasan. Perubahan baru disimpan setelah kamu menekan Terapkan; tekan Batal untuk mengabaikannya. Penghapusan hanya diusulkan jika kamu memintanya dengan jelas.",
  },
  {
    value: "ai-not-configured",
    question: "Kenapa Asisten AI menampilkan \"Layanan AI belum dikonfigurasi\"?",
    answer:
      "Pesan itu muncul jika server Noteaa belum memiliki environment variable GEMINI_API_KEY. Fitur lain tetap berjalan normal. Hubungi pengelola aplikasi atau lengkapi konfigurasi server untuk mengaktifkan Asisten AI.",
  },
  {
    value: "daily-reminder",
    question: "Bagaimana pengingat harian dan notifikasi browser bekerja?",
    answer:
      "Jika diaktifkan di Pengaturan, lonceng notifikasi menampilkan pengingat setiap hari pukul 08.00 waktu lokal perangkatmu. Notifikasi browser juga bisa dinyalakan, tetapi browser akan meminta izin terlebih dahulu dan notifikasi hanya muncul saat aplikasi terbuka.",
  },
  {
    value: "theme",
    question: "Apakah tema terang atau gelap bisa diubah manual?",
    answer:
      "Tidak. Noteaa mengikuti pengaturan tema perangkatmu secara otomatis. Saat perangkat beralih ke mode gelap atau terang, tampilan Noteaa ikut berubah tanpa perlu memuat ulang halaman.",
  },
  {
    value: "data-security",
    question: "Di mana data saya disimpan dan apakah aman?",
    answer:
      "Data disimpan di Firestore milik akunmu dan hanya bisa diakses melalui server Noteaa menggunakan ID pengguna dari sesi Clerk. Jangan pernah mengetik API key, kata sandi, atau credential lain ke dalam chat atau formulir catatan.",
  },
  {
    value: "dates",
    question: "Zona waktu apa yang dipakai Noteaa?",
    answer:
      "Semua tanggal ditampilkan dalam format Indonesia, misalnya 13 Nov 2026. Pengingat harian mengikuti jam perangkatmu, sedangkan konteks tanggal untuk Asisten AI di server memakai zona waktu Asia/Jakarta.",
  },
]

const shortcuts = [
  {
    icon: Command,
    title: "Pencarian global",
    description: "Tekan Ctrl+K (atau ⌘K di Mac) untuk mencari tugas, catatan, project, dan acara.",
  },
  {
    icon: Plus,
    title: "Tambah data",
    description: "Gunakan tombol tambah melayang di kanan bawah untuk membuat data sesuai halaman yang sedang dibuka.",
  },
  {
    icon: Bot,
    title: "Asisten AI",
    description: "Minta bantuan membuat atau merapikan data lewat percakapan bahasa Indonesia.",
  },
]

export function HelpContent() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 animate-fade-in">
      <div className="grid gap-3 sm:grid-cols-3">
        {shortcuts.map((item) => (
          <div key={item.title} className="rounded-2xl border border-border bg-card p-4 shadow-card">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <item.icon className="size-5" />
            </span>
            <p className="mt-3 text-sm font-semibold text-foreground">{item.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
          </div>
        ))}
      </div>

      <Card className="gap-3 rounded-2xl p-4 shadow-card sm:p-5">
        <div className="flex items-center gap-2">
          <HelpCircle className="size-5 text-primary" />
          <h2 className="text-base font-bold text-foreground">Pertanyaan umum</h2>
        </div>
        <Accordion type="single" collapsible className="w-full">
          {faqs.map((faq) => (
            <AccordionItem key={faq.value} value={faq.value} className="border-border">
              <AccordionTrigger className="min-h-11 py-3.5 text-left text-sm font-semibold text-foreground hover:no-underline">
                {faq.question}
              </AccordionTrigger>
              <AccordionContent className="pb-4 text-sm leading-relaxed text-muted-foreground">
                {faq.answer}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Card>

      <div className="flex flex-col gap-2 rounded-2xl border border-dashed border-border bg-card/60 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 text-muted-foreground">
          <Keyboard className="size-4 shrink-0 text-primary" />
          Butuh panduan cepat? Mulai dari halaman Tugas atau tanya Asisten AI.
        </p>
        <div className="flex gap-2">
          <Link
            href="/tasks"
            className="inline-flex min-h-11 items-center rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            Buka Tugas
          </Link>
          <Link
            href="/chatbot"
            className="inline-flex min-h-11 items-center rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
          >
            Tanya AI
          </Link>
        </div>
      </div>
    </div>
  )
}
