import type { PlaySave, PlayState, Project, RouteNode, SeenCg } from './index'

export type PackageSnapshot = Omit<PlayState, 'seenCgs' | 'routeAnchorId' | 'sessionId'> & {
  seenCgs?: Array<Omit<SeenCg, 'url'> & { url: string | { assetHash: string } }>
}

export interface ProjectPackage {
  format: 'luma-project'
  version: 1
  project: Project
  archive: {
    nodes: Array<{ node: RouteNode; snapshot: PackageSnapshot }>
    saves: PlaySave[]
    cgAssets: Array<{ hash: string; url: string }>
  }
  live2dBundles: Array<{ id: string; files: Array<{ path: string; base64: string }> }>
}

export interface SavePackage extends Pick<ProjectPackage, 'archive' | 'live2dBundles'> {
  format: 'luma-save'
  version: 1
  originId: string
  projectTitle: string
}
