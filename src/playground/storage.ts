import { PRESETS } from './presets';

export type DocMode = 'dsl' | 'markdown';

export interface SavedDoc {
  id: string;
  name: string;
  mode: DocMode;
  content: string;
  updatedAt: number;
  builtinId?: string;
}

export interface WorkspaceState {
  activeId: string;
  docs: SavedDoc[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const WORKSPACE_STORAGE_KEY = 'md-topo.workspace.v1';

const NEW_DSL_TEMPLATE = `# 新建拓扑图
title: 新建拓扑图

a: 入口节点 (blue)
b: 核心处理
c: 数据存储 (cylinder, green)

row: a
row: b
row: c

a -> b
b -> c
`;

const NEW_MD_TEMPLATE = `# 新建 Markdown 文档

在这里编写正文，并通过 \`\`\`mdtopo 代码块嵌入架构图：

\`\`\`mdtopo
client: 客户端 (pill, blue)
api: API 服务
db: 数据库 (cylinder, green)

row: client, api, db

client -> api : HTTPS
api -> db : SQL
\`\`\`
`;

function genId(): string {
  return `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

export function createInitialWorkspace(): WorkspaceState {
  const now = Date.now();
  const docs: SavedDoc[] = PRESETS.map((p, idx) => ({
    id: `builtin_${p.id}`,
    name: p.name,
    mode: p.mode,
    content: p.content,
    updatedAt: now - (PRESETS.length - idx) * 1000,
    builtinId: p.id,
  }));
  return {
    activeId: docs[0].id,
    docs,
  };
}

export function loadWorkspace(storage: StorageLike | null = defaultStorage()): WorkspaceState {
  if (storage) {
    try {
      const raw = storage.getItem(WORKSPACE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
        if (Array.isArray(parsed.docs) && parsed.docs.length > 0) {
          const docs: SavedDoc[] = parsed.docs
            .filter(
              (d): d is SavedDoc =>
                Boolean(d) &&
                typeof d.id === 'string' &&
                typeof d.name === 'string' &&
                typeof d.content === 'string' &&
                (d.mode === 'dsl' || d.mode === 'markdown')
            )
            .map((d) => ({
              id: d.id,
              name: d.name,
              mode: d.mode,
              content: d.content,
              updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : Date.now(),
              builtinId: typeof d.builtinId === 'string' ? d.builtinId : undefined,
            }));

          if (docs.length > 0) {
            const activeId =
              typeof parsed.activeId === 'string' &&
              docs.some((d) => d.id === parsed.activeId)
                ? parsed.activeId
                : docs[0].id;
            return { activeId, docs };
          }
        }
      }
    } catch {
      // Fallback to initial workspace on corrupted JSON
    }
  }

  const initial = createInitialWorkspace();
  saveWorkspace(initial, storage);
  return initial;
}

export function saveWorkspace(
  state: WorkspaceState,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or private-mode errors gracefully
  }
}

export function getActiveDoc(state: WorkspaceState): SavedDoc {
  return state.docs.find((d) => d.id === state.activeId) ?? state.docs[0];
}

export function createDoc(
  state: WorkspaceState,
  opts: { name?: string; mode?: DocMode; content?: string } = {}
): WorkspaceState {
  const mode: DocMode = opts.mode ?? 'dsl';
  const baseName = opts.name?.trim() || (mode === 'markdown' ? '新建文档' : '新建拓扑');
  const existingNames = new Set(state.docs.map((d) => d.name));
  let finalName = baseName;
  let seq = 2;
  while (existingNames.has(finalName)) {
    finalName = `${baseName} ${seq++}`;
  }

  const doc: SavedDoc = {
    id: genId(),
    name: finalName,
    mode,
    content: opts.content ?? (mode === 'markdown' ? NEW_MD_TEMPLATE : NEW_DSL_TEMPLATE),
    updatedAt: Date.now(),
  };

  return {
    activeId: doc.id,
    docs: [doc, ...state.docs],
  };
}

export function duplicateDoc(state: WorkspaceState, id: string): WorkspaceState {
  const src = state.docs.find((d) => d.id === id);
  if (!src) return state;
  return createDoc(state, {
    name: `${src.name} 副本`,
    mode: src.mode,
    content: src.content,
  });
}

export function renameDoc(
  state: WorkspaceState,
  id: string,
  newName: string
): WorkspaceState {
  const trimmed = newName.trim();
  if (!trimmed) return state;
  return {
    ...state,
    docs: state.docs.map((d) =>
      d.id === id ? { ...d, name: trimmed, updatedAt: Date.now() } : d
    ),
  };
}

export function updateDocContent(
  state: WorkspaceState,
  id: string,
  content: string
): WorkspaceState {
  return {
    ...state,
    docs: state.docs.map((d) =>
      d.id === id ? { ...d, content, updatedAt: Date.now() } : d
    ),
  };
}

export function updateDocMode(
  state: WorkspaceState,
  id: string,
  mode: DocMode
): WorkspaceState {
  return {
    ...state,
    docs: state.docs.map((d) =>
      d.id === id ? { ...d, mode, updatedAt: Date.now() } : d
    ),
  };
}

export function deleteDoc(state: WorkspaceState, id: string): WorkspaceState {
  const idx = state.docs.findIndex((d) => d.id === id);
  if (idx === -1) return state;

  const nextDocs = state.docs.filter((d) => d.id !== id);
  if (nextDocs.length === 0) {
    return createDoc({ activeId: '', docs: [] }, { name: '新建拓扑', mode: 'dsl' });
  }

  const nextActiveId =
    state.activeId === id
      ? nextDocs[Math.min(idx, nextDocs.length - 1)].id
      : state.activeId;

  return {
    activeId: nextActiveId,
    docs: nextDocs,
  };
}

export function restoreBuiltinDocs(
  state: WorkspaceState
): { state: WorkspaceState; addedCount: number } {
  const existingBuiltins = new Set(
    state.docs.map((d) => d.builtinId).filter((x): x is string => Boolean(x))
  );
  const now = Date.now();
  const toAdd: SavedDoc[] = [];

  for (const preset of PRESETS) {
    if (existingBuiltins.has(preset.id)) continue;
    toAdd.push({
      id: `builtin_${preset.id}_${now.toString(36)}`,
      name: preset.name,
      mode: preset.mode,
      content: preset.content,
      updatedAt: now,
      builtinId: preset.id,
    });
  }

  if (toAdd.length === 0) {
    return { state, addedCount: 0 };
  }

  return {
    state: {
      activeId: toAdd[0].id,
      docs: [...state.docs, ...toAdd],
    },
    addedCount: toAdd.length,
  };
}
