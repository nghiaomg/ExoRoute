import codexLogo from '../../../../assets/providers/codex.webp';
import commandCodeLogo from '../../../../assets/providers/commandcode.webp';
import kiloCodeLogo from '../../../../assets/providers/kilocode.webp';
import openCodeLogo from '../../../../assets/providers/opencode.webp';
import openRouterLogo from '../../../../assets/providers/openrouter.webp';
import nvidiaLogo from '../../../../assets/providers/nvidia.webp';
import clineLogo from '../../../../assets/providers/cline.webp';
import freebuffLogo from '../../../../assets/providers/freebuff.webp';
import antigravityLogo from '../../../../assets/providers/antigravity.webp';
import devinLogo from '../../../../assets/providers/devinai.webp';
import kiroLogo from '../../../../assets/providers/kiro.webp';
import minimaxLogo from '../../../../assets/providers/minimax.webp';
import openaiLogo from '../../../../assets/models/openai.svg';
import claudeLogo from '../../../../assets/models/claude.svg';
import geminiLogo from '../../../../assets/models/gemini.svg';
import deepseekLogo from '../../../../assets/models/deepseek.svg';
import grokLogo from '../../../../assets/models/grok.svg';
import mistralLogo from '../../../../assets/models/mistral.svg';
import qwenLogo from '../../../../assets/models/qwen.svg';
import perplexityLogo from '../../../../assets/models/perplexity.svg';
import groqLogo from '../../../../assets/models/groq.svg';
import cerebrasLogo from '../../../../assets/models/cerebras.svg';
import togetherLogo from '../../../../assets/models/together.svg';
import fireworksLogo from '../../../../assets/models/fireworks.svg';
import kimiLogo from '../../../../assets/models/kimi.svg';
import zaiLogo from '../../../../assets/models/z-ai.svg';

const adapterLogos: Record<string, string> = {
  command_code: commandCodeLogo,
  kilo_gateway: kiloCodeLogo,
  openai_codex: codexLogo,
  opencode_go: openCodeLogo,
  opencode_zen: openCodeLogo,
  openrouter: openRouterLogo,
  nvidia_nim: nvidiaLogo,
  cline: clineLogo,
  clinepass: clineLogo,
  freebuff: freebuffLogo,
  antigravity: antigravityLogo,
  openai: openaiLogo,
  anthropic: claudeLogo,
  gemini: geminiLogo,
  deepseek: deepseekLogo,
  xai: grokLogo,
  mistral: mistralLogo,
  perplexity: perplexityLogo,
  groq: groqLogo,
  cerebras: cerebrasLogo,
  dashscope: qwenLogo,
  together: togetherLogo,
  fireworks: fireworksLogo,
  moonshot: kimiLogo,
  zhipu: zaiLogo,
  minimax: minimaxLogo,
  devin_cli: devinLogo,
  devin_desktop: devinLogo,
  kiro: kiroLogo,
};

export function providerLogoSrc(value?: string | null): string | null {
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const ipv4 = host.split('.').map(Number);
    const isIpv4 = ipv4.length === 4 && ipv4.every((part) => Number.isInteger(part) && part >= 0 && part <= 255);
    const privateIpv4 = isIpv4 && (
      ipv4[0] === 0 || ipv4[0] === 10 || ipv4[0] === 127 || ipv4[0] >= 224
      || (ipv4[0] === 169 && ipv4[1] === 254)
      || (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31)
      || (ipv4[0] === 192 && ipv4[1] === 168)
      || (ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127)
    );
    const privateIpv6 = host.includes(':') && (
      host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd')
      || host.startsWith('fe80:') || host.startsWith('::ffff:')
    );
    const localHostname = host === 'localhost' || host.endsWith('.localhost')
      || host === 'local' || host.endsWith('.local')
      || host.endsWith('.localdomain') || host.endsWith('.lan')
      || host === 'internal' || host.endsWith('.internal')
      || host === 'home' || host.endsWith('.home') || host.endsWith('.home.arpa')
      || !host.includes('.') || ['.test', '.invalid', '.example', '.onion'].some((suffix) => host.endsWith(suffix));
    if (url.protocol !== 'https:' || url.username || url.password || localHostname || privateIpv4 || privateIpv6) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function providerDefaultLogo(
  adapterId?: string | null,
  _providerId?: string | null,
  _name?: string | null,
): string | null {
  // Bundled vendor assets are keyed by adapter id only. Custom providers keep
  // their backend logo_url (providerLogoSrc); no name-substring guessing.
  if (!adapterId) return null;
  return adapterLogos[adapterId] ?? null;
}

export function providerLogo(
  value?: string | null,
  adapterId?: string | null,
  providerId?: string | null,
  name?: string | null,
): string | null {
  return providerLogoSrc(value) ?? providerDefaultLogo(adapterId, providerId, name);
}
