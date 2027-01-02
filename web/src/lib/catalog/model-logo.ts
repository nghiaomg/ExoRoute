import subqLogo from '../../../../assets/providers/subq.svg';
import { pickModelVendor } from './model-vendor';

const modelAssets = import.meta.glob('../../../../assets/models/*.{svg,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
});

function logoByStem(): Record<string, string> {
  const logos: Record<string, string> = { subq: subqLogo };
  for (const [path, url] of Object.entries(modelAssets)) {
    if (typeof url !== 'string') continue;
    const stem = path.split('/').pop()?.replace(/\.(svg|webp)$/, '');
    if (stem && !logos[stem]) logos[stem] = url;
  }
  return logos;
}

const modelLogos = logoByStem();
const modelVendors = new Set(Object.keys(modelLogos));

export function modelLogoSrc(model: string | null | undefined): string | null {
  const vendor = pickModelVendor(model, modelVendors);
  return vendor ? (modelLogos[vendor] ?? null) : null;
}
