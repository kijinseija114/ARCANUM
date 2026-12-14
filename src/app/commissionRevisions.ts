import { restoreRevision, type WorkBinding, type WorkReference } from '../field/grimoire'
import { checkedSnapshot } from '../field/workReference'
import { LanguageClient } from '../ide/language-service/client'
import { commissions } from '../profile/commissions'
import { download } from './storage'

function snapshot(ref: WorkReference, live?: WorkBinding) {
  return live ? checkedSnapshot(ref, live.snapshotWork()) : commissions.read(ref)
}

// C5 and workshop reads use an isolated Worker. They cannot sync an archived
// source over the editor's current document or update its diagnostics.
export async function openRevision(ref: WorkReference, live?: WorkBinding) {
  const copy = await snapshot(ref, live)
  const client = new LanguageClient(() => {})
  try { return await restoreRevision(client, copy) }
  finally { client.dispose() }
}

export async function exportRevision(ref: WorkReference, live?: WorkBinding) {
  const copy = await snapshot(ref, live)
  const graph = copy.kind === 'graph'
  download(copy.text, 'glimmer-' + copy.ref.revision.slice(-12) + (graph ? '.acn.json' : '.arc'),
    graph ? 'application/json' : 'text/plain')
}

export const revisionActions = {
  record: commissions.record,
  save: commissions.save,
  list: commissions.list,
  open: openRevision,
  export: exportRevision,
}
export type RevisionActions = typeof revisionActions
export type OpenedRevision = Awaited<ReturnType<typeof openRevision>>
