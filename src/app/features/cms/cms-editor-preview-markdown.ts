import MarkdownIt from 'markdown-it';

import { ContentBlock } from '@domain/models/storefront.model';

const markdown = new MarkdownIt('commonmark', { html: false, maxNesting: 32 });

export function editorialMarkdown(block: ContentBlock): ContentBlock {
  if (block.format !== 'markdown' || block.rendered_html != null || !block.body) {
    return block;
  }
  return { ...block, rendered_html: markdown.render(block.body) };
}
