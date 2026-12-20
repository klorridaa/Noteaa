import { addDaysToKey, formatDateId, formatTimeId, getPromptDateContext } from "./date"
import type { EventContext, ProjectContext, TaskContext } from "./chat-prompt"

function taskLine(task: TaskContext) {
  const project = task.project ? ` · ${task.project}` : ""
  const due = task.dueDate ? ` · tenggat ${formatDateId(task.dueDate, "short")}` : ""
  return `"${task.title}"${project}${due}`
}

function eventLine(event: EventContext) {
  const time = event.time ? `, ${formatTimeId(event.time)}` : ""
  return `"${event.title}" · ${formatDateId(event.date, "short")}${time}`
}

function projectLine(project: ProjectContext) {
  return `Project "${project.name}" · target ${formatDateId(project.dueDate, "short")}`
}

function section(label: string, items: string[]) {
  return `${label}: ${items.length ? items.join("; ") : "Tidak ada."}`
}

/** Deterministic, fast schedule recap that includes overdue items instead of only today's agenda. */
export function buildScheduleRecap(
  tasks: TaskContext[],
  projects: ProjectContext[],
  events: EventContext[],
  now: Date = new Date(),
): string {
  const context = getPromptDateContext(now)
  const today = context.today
  const weekEnd = addDaysToKey(today, 7)
  const activeTasks = tasks.filter((task) => !task.completed)

  const overdueTasks = activeTasks
    .filter((task) => task.dueDate && task.dueDate < today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const todayTasks = activeTasks.filter((task) => task.dueDate === today)
  const upcomingTasks = activeTasks
    .filter((task) => task.dueDate > today && task.dueDate <= weekEnd)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const laterTasks = activeTasks
    .filter((task) => task.dueDate > weekEnd)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const noDateTasks = activeTasks.filter((task) => !task.dueDate)

  const overdueProjects = projects
    .filter((project) => project.dueDate && project.dueDate < today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const todayProjects = projects.filter((project) => project.dueDate === today)
  const upcomingProjects = projects
    .filter((project) => project.dueDate > today && project.dueDate <= weekEnd)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const laterProjects = projects
    .filter((project) => project.dueDate > weekEnd)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))

  const todayEvents = events.filter((event) => event.date === today)
  const upcomingEvents = events
    .filter((event) => event.date > today && event.date <= weekEnd)
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
  const laterEvents = events
    .filter((event) => event.date > weekEnd)
    .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))

  const overdue = [...overdueTasks.map(taskLine), ...overdueProjects.map(projectLine)]
  const todayItems = [...todayTasks.map(taskLine), ...todayProjects.map(projectLine), ...todayEvents.map(eventLine)]
  const upcoming = [
    ...upcomingTasks.map(taskLine),
    ...upcomingProjects.map(projectLine),
    ...upcomingEvents.map(eventLine),
  ]
  const later = [
    ...laterTasks.map(taskLine),
    ...laterProjects.map(projectLine),
    ...laterEvents.map(eventLine),
  ]
  const noDate = noDateTasks.map(taskLine)

  if (overdue.length + todayItems.length + upcoming.length + later.length + noDate.length === 0) {
    return "Belum ada jadwal aktif. Tidak ada tugas terlambat, agenda hari ini, agenda 7 hari ke depan, jadwal setelahnya, atau tugas tanpa tanggal."
  }

  const lines = [
    section("Terlambat", overdue),
    section("Hari ini", todayItems),
    section("7 hari ke depan", upcoming),
  ]
  if (later.length > 0) lines.push(section("Setelah 7 hari", later))
  lines.push(section("Tanpa tanggal", noDate))
  return lines.join("\n")
}
