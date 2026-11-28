import type {
  BlurIntensity,
  EffectsQualityMode,
  VirtualBackgroundId,
  VisualEffectsConfig,
} from '../types/connectmeet';

export interface BuiltInVirtualBackground {
  id: VirtualBackgroundId;
  label: string;
  category: 'Workspace' | 'Nature' | 'Abstract';
  kind: 'image' | 'procedural';
  url?: string;
  previewCss?: string;
}

export const BUILT_IN_VIRTUAL_BACKGROUNDS: BuiltInVirtualBackground[] = [
  {
    id: 'office',
    label: 'Modern Office',
    category: 'Workspace',
    kind: 'image',
    url: '/src/assets/images/bg_virtual_office_1795618382356.jpg',
  },
  {
    id: 'meeting-room',
    label: 'Professional Meeting Room',
    category: 'Workspace',
    kind: 'image',
    url: '/src/assets/images/hero_conference_room_1795618388105.jpg',
  },
  {
    id: 'studio',
    label: 'Minimal Studio',
    category: 'Workspace',
    kind: 'image',
    url: '/src/assets/images/bg_virtual_studio_1795618384365.jpg',
  },
  {
    id: 'home-office',
    label: 'Home Office',
    category: 'Workspace',
    kind: 'image',
    url: '/src/assets/images/bg_home_office_1795888543050.jpg',
  },
  {
    id: 'library',
    label: 'Library',
    category: 'Workspace',
    kind: 'image',
    url: '/src/assets/images/bg_library_1795888543367.jpg',
  },
  {
    id: 'tech-workspace',
    label: 'Technology Workspace',
    category: 'Workspace',
    kind: 'image',
    url: '/src/assets/images/bg_tech_workspace_1795888552916.jpg',
  },
  {
    id: 'nature',
    label: 'Nature',
    category: 'Nature',
    kind: 'image',
    url: '/src/assets/images/bg_nature_1795888544758.jpg',
  },
  {
    id: 'mountain',
    label: 'Mountain View',
    category: 'Nature',
    kind: 'image',
    url: '/src/assets/images/bg_mountain_view_1795888549247.jpg',
  },
  {
    id: 'beach',
    label: 'Beach',
    category: 'Nature',
    kind: 'image',
    url: '/src/assets/images/bg_beach_1795888552534.jpg',
  },
  {
    id: 'gradient',
    label: 'Abstract Gradient',
    category: 'Abstract',
    kind: 'procedural',
    previewCss:
      'radial-gradient(circle at 18% 22%, rgba(56, 189, 248, 0.72), transparent 46%), radial-gradient(circle at 82% 28%, rgba(124, 58, 237, 0.76), transparent 48%), radial-gradient(circle at 52% 84%, rgba(37, 99, 235, 0.65), transparent 52%), linear-gradient(135deg, #0b1326 0%, #162447 50%, #1c1938 100%)',
  },
];

export const BLUR_INTENSITY_OPTIONS: Array<{
  id: BlurIntensity;
  label: string;
  description: string;
  px: number;
}> = [
  {
    id: 'light',
    label: 'Light Blur',
    description: 'Subtle depth-of-field softening',
    px: 8,
  },
  {
    id: 'standard',
    label: 'Standard Blur',
    description: 'Balanced privacy for home & office',
    px: 15,
  },
  {
    id: 'strong',
    label: 'Strong Blur',
    description: 'Maximum background privacy',
    px: 24,
  },
];

export const QUALITY_MODE_OPTIONS: Array<{
  id: EffectsQualityMode;
  label: string;
  description: string;
  maxWidth: number;
  maxHeight: number;
  targetFps: number;
  segmentInterval: number;
  maskFeatherPx: number;
  temporalAlpha: number;
}> = [
  {
    id: 'performance',
    label: 'Performance',
    description: 'Lower CPU/GPU usage for battery & older laptops',
    maxWidth: 640,
    maxHeight: 360,
    targetFps: 20,
    segmentInterval: 2,
    maskFeatherPx: 2.0,
    temporalAlpha: 0.62,
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Smooth edges and steady frame rate',
    maxWidth: 960,
    maxHeight: 540,
    targetFps: 24,
    segmentInterval: 1,
    maskFeatherPx: 2.5,
    temporalAlpha: 0.68,
  },
  {
    id: 'quality',
    label: 'Quality',
    description: 'Full HD 720p compositing with finest hair detail',
    maxWidth: 1280,
    maxHeight: 720,
    targetFps: 30,
    segmentInterval: 1,
    maskFeatherPx: 2.8,
    temporalAlpha: 0.72,
  },
];

export function hasWebGlSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

export function detectRecommendedQualityMode(): EffectsQualityMode {
  if (typeof navigator === 'undefined') return 'balanced';
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 4;
  const webgl = hasWebGlSupport();

  if (!webgl || cores <= 4 || memory <= 4) {
    return 'performance';
  }
  if (cores >= 8 && memory >= 8) {
    return 'quality';
  }
  return 'balanced';
}

export function createDefaultVisualEffectsConfig(): VisualEffectsConfig {
  return {
    mode: 'none',
    blurIntensity: 'standard',
    virtualBackgroundId: 'office',
    customBackgroundUrl: null,
    customBackgroundName: null,
    qualityMode: detectRecommendedQualityMode(),
    softLighting: false,
    backgroundColorCorrection: true,
    edgeEnhancement: true,
  };
}

export function needsBackgroundSegmentation(config: VisualEffectsConfig): boolean {
  if (config.mode === 'blur' || config.mode === 'virtual') return true;
  if (config.mode === 'custom' && Boolean(config.customBackgroundUrl)) return true;
  return false;
}

export function isVisualEffectsActive(config: VisualEffectsConfig): boolean {
  return needsBackgroundSegmentation(config) || config.softLighting;
}

export function getActiveEffectLabel(config: VisualEffectsConfig): string {
  if (config.mode === 'blur') {
    const opt = BLUR_INTENSITY_OPTIONS.find((b) => b.id === config.blurIntensity);
    return opt?.label || 'Background Blur';
  }
  if (config.mode === 'virtual') {
    const bg = BUILT_IN_VIRTUAL_BACKGROUNDS.find((b) => b.id === config.virtualBackgroundId);
    return bg?.label || 'Virtual Background';
  }
  if (config.mode === 'custom' && config.customBackgroundUrl) {
    return config.customBackgroundName
      ? `Custom: ${config.customBackgroundName}`
      : 'Custom Background';
  }
  if (config.softLighting) {
    return 'Soft Lighting';
  }
  return 'Original';
}

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const MAX_CUSTOM_BG_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_EXPORT_WIDTH = 1920;
const MAX_EXPORT_HEIGHT = 1080;

export async function validateAndLoadCustomBackgroundFile(
  file: File
): Promise<{ url: string; name: string }> {
  const mimeOk = file.type ? ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase()) : false;
  const extOk = ALLOWED_EXTENSIONS.test(file.name);
  if (!mimeOk && !extOk) {
    throw new Error('Unsupported image format. Please choose a JPG, JPEG, PNG, or WebP file.');
  }
  if (file.size === 0) {
    throw new Error('The selected image file is empty.');
  }
  if (file.size > MAX_CUSTOM_BG_BYTES) {
    throw new Error('Image is too large. Please upload an image smaller than 10 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error('Could not decode this image. Please try another JPG, PNG, or WebP file.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW < 64 || natH < 64) {
      throw new Error('Image resolution is too small. Please choose an image at least 64×64 pixels.');
    }

    // Normalize & cap resolution at 1920x1080 so transitions across lobby -> meeting are instant and leak-free
    const scale = Math.min(1, MAX_EXPORT_WIDTH / natW, MAX_EXPORT_HEIGHT / natH);
    const outW = Math.max(64, Math.round(natW * scale));
    const outH = Math.max(64, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to process custom background image in this browser.');
    }
    ctx.drawImage(img, 0, 0, outW, outH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 32) || 'Custom image';
    return { url: dataUrl, name: cleanName };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
