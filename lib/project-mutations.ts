import "server-only"
import { getAdminFirestore } from "@/lib/firebase-admin"
import { getUserCollection } from "@/lib/user-data-api"
import { normalizeProjectName } from "@/lib/labels"

type ProjectFields = { name: string; dueDate: string; createdAt?: number }
type ProjectMutationResult =
  | { ok: true; id?: string }
  | { ok: false; reason: "not_found" | "duplicate_name" | "too_many_projects" | "too_many_tasks" }

const MAX_PROJECTS_TO_CHECK = 500
const MAX_LINKED_TASKS_TO_UPDATE = 450

export async function createUserProject(userId: string, value: ProjectFields): Promise<ProjectMutationResult> {
  const projects = getUserCollection(userId, "projects")
  const reference = projects.doc()
  return getAdminFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(projects.limit(MAX_PROJECTS_TO_CHECK + 1))
    if (snapshot.size > MAX_PROJECTS_TO_CHECK) return { ok: false, reason: "too_many_projects" } as const
    const nameKey = normalizeProjectName(value.name)
    if (snapshot.docs.some((document) => normalizeProjectName(String(document.data().name ?? "")) === nameKey)) {
      return { ok: false, reason: "duplicate_name" } as const
    }
    transaction.create(reference, value)
    return { ok: true, id: reference.id } as const
  })
}

export async function updateUserProject(
  userId: string,
  id: string,
  updates: Partial<ProjectFields>,
): Promise<ProjectMutationResult> {
  const projects = getUserCollection(userId, "projects")
  const tasks = getUserCollection(userId, "tasks")
  const projectReference = projects.doc(id)
  return getAdminFirestore().runTransaction(async (transaction) => {
    const projectSnapshot = await transaction.get(projects.limit(MAX_PROJECTS_TO_CHECK + 1))
    if (projectSnapshot.size > MAX_PROJECTS_TO_CHECK) return { ok: false, reason: "too_many_projects" } as const
    const project = projectSnapshot.docs.find((document) => document.id === id)
    if (!project) return { ok: false, reason: "not_found" } as const
    const currentName = typeof project.data().name === "string" ? project.data().name : ""
    const nextName = updates.name ?? currentName
    const nextKey = normalizeProjectName(nextName)
    if (
      updates.name !== undefined &&
      projectSnapshot.docs.some(
        (document) => document.id !== id && normalizeProjectName(String(document.data().name ?? "")) === nextKey,
      )
    ) {
      return { ok: false, reason: "duplicate_name" } as const
    }

    const rename = updates.name !== undefined && normalizeProjectName(currentName) !== nextKey
    const taskSnapshot = rename ? await transaction.get(tasks.limit(MAX_LINKED_TASKS_TO_UPDATE + 1)) : null
    if (taskSnapshot && taskSnapshot.size > MAX_LINKED_TASKS_TO_UPDATE) {
      return { ok: false, reason: "too_many_tasks" } as const
    }

    if (rename && taskSnapshot) {
      for (const task of taskSnapshot.docs) {
        const taskProject = task.data().project
        if (typeof taskProject === "string" && normalizeProjectName(taskProject) === normalizeProjectName(currentName)) {
          transaction.update(task.ref, { project: nextName })
        }
      }
    }
    transaction.update(projectReference, updates)
    return { ok: true } as const
  })
}

export async function deleteUserProject(userId: string, id: string): Promise<ProjectMutationResult> {
  const projects = getUserCollection(userId, "projects")
  const tasks = getUserCollection(userId, "tasks")
  const projectReference = projects.doc(id)
  return getAdminFirestore().runTransaction(async (transaction) => {
    const projectSnapshot = await transaction.get(projects.limit(MAX_PROJECTS_TO_CHECK + 1))
    if (projectSnapshot.size > MAX_PROJECTS_TO_CHECK) return { ok: false, reason: "too_many_projects" } as const
    const project = projectSnapshot.docs.find((document) => document.id === id)
    if (!project) return { ok: false, reason: "not_found" } as const
    const projectName = typeof project.data().name === "string" ? project.data().name : ""
    const taskSnapshot = await transaction.get(tasks.limit(MAX_LINKED_TASKS_TO_UPDATE + 1))
    if (taskSnapshot.size > MAX_LINKED_TASKS_TO_UPDATE) {
      return { ok: false, reason: "too_many_tasks" } as const
    }
    for (const task of taskSnapshot.docs) {
      const taskProject = task.data().project
      if (typeof taskProject === "string" && normalizeProjectName(taskProject) === normalizeProjectName(projectName)) {
        transaction.update(task.ref, { project: "" })
      }
    }
    transaction.delete(projectReference)
    return { ok: true } as const
  })
}

export function projectMutationError(result: Extract<ProjectMutationResult, { ok: false }>) {
  switch (result.reason) {
    case "not_found":
      return { status: 404, message: "Project tidak ditemukan." }
    case "duplicate_name":
      return { status: 409, message: "Nama project sudah dipakai. Gunakan nama lain." }
    case "too_many_projects":
      return { status: 409, message: "Terlalu banyak project untuk memeriksa nama dengan aman. Hubungi pengelola aplikasi." }
    case "too_many_tasks":
      return { status: 409, message: "Terlalu banyak tugas untuk mengubah relasi project dengan aman. Coba lagi setelah data dirapikan." }
  }
}
