export const CMS_EDITOR_PREVIEW_PATH = '/preview/cms-editor';

export function isCmsEditorPreview(pathname: string): boolean {
  return pathname === CMS_EDITOR_PREVIEW_PATH || pathname === CMS_EDITOR_PREVIEW_PATH + '/';
}
