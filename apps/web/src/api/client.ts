import type {
  CreateRelationResponse,
  NotebookGraph,
  NotebookOption,
  NoteDetail,
  RelationSubgraph,
} from '@/types/graph'

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  })
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const err = (await res.json()) as { error?: string }
      if (err.error) message = err.error
    } catch {
      // ignore non-json error body
    }
    throw new Error(message)
  }
  return (await res.json()) as T
}

export const zkApi = {
  getGraph(): Promise<NotebookGraph> {
    return requestJson<NotebookGraph>('/api/graph')
  },

  refreshGraph(): Promise<NotebookGraph> {
    return requestJson<NotebookGraph>('/api/graph/refresh', { method: 'POST' })
  },

  listNotebooks(): Promise<NotebookOption[]> {
    return requestJson<NotebookOption[]>('/api/notebooks')
  },

  switchNotebook(path: string): Promise<NotebookGraph> {
    return requestJson<NotebookGraph>('/api/notebooks/switch', {
      method: 'POST',
      body: JSON.stringify({ path }),
    })
  },

  getRelationSubgraph(centerId: string, expandedIds: string[]): Promise<RelationSubgraph> {
    return requestJson<RelationSubgraph>('/api/relations/subgraph', {
      method: 'POST',
      body: JSON.stringify({ centerId, expandedIds }),
    })
  },

  getNoteDetail(noteId: string): Promise<NoteDetail> {
    const params = new URLSearchParams({ id: noteId })
    return requestJson<NoteDetail>(`/api/notes?${params.toString()}`)
  },

  createRelation(
    sourceId: string,
    targetId: string,
    label?: string,
  ): Promise<CreateRelationResponse> {
    return requestJson<CreateRelationResponse>('/api/relations', {
      method: 'POST',
      body: JSON.stringify({
        sourceId,
        targetId,
        label: label?.trim() ? label.trim() : null,
      }),
    })
  },
}
