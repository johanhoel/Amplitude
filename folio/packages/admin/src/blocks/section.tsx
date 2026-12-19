// core/section (PLAN 4.5, 12.7): a full-width band with its content in .fo-section-inner, which takes the child
// blocks and their drop slots.
import type { SectionAttrs } from '@folio/shared/blocks';
import { defineModule, mod, useAttrs, useRootProps } from './common';

const TAGS = ['section', 'div', 'header', 'footer', 'aside'] as const;

export const sectionEdit = defineModule<SectionAttrs>({
  type: 'core/section',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, {
      class: [mod('inner', a.innerWidth, 'content'), mod('min-h', a.minHeight, 'auto'), mod('valign', a.vAlign, 'top')],
    });
    const Tag = TAGS.includes(a.tag) ? a.tag : 'section';
    const { InnerBlocks } = p;
    return (
      <Tag {...root}>
        <InnerBlocks className="fo-section-inner" />
      </Tag>
    );
  },
});
