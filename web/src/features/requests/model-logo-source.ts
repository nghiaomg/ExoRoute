import subqLogo from '../../../../assets/providers/subq.svg';
import { pickModelVendor } from '../../lib/catalog/model-vendor';

const MODEL_LOGOS: Readonly<Record<string, string>> = { subq: subqLogo };

export function modelLogoSrc(model: string | null | undefined): string | null {
  const vendor = pickModelVendor(model, new Set(Object.keys(MODEL_LOGOS)));
  return vendor ? (MODEL_LOGOS[vendor] ?? null) : null;
}
