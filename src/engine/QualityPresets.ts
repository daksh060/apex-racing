export type QualityPresetName = 'ultra4k' | 'high' | 'balanced' | 'performance' | 'potato';

export interface QualityPreset {
  readonly label: string;
  readonly renderScale: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly shadowMapSize: number;
  readonly bloomMips: number;
  readonly taa: boolean;
  readonly sharpness: number;
  readonly motionBlur: boolean;
  readonly drsMinScale: number;
  readonly drsMaxScale: number;
  readonly bloomStrength: number;
}

export const QUALITY_PRESETS: Readonly<Record<QualityPresetName, QualityPreset>> = {
  ultra4k: { label: 'ULTRA 4K', renderScale: .88, outputWidth: 3840, outputHeight: 2160,
    shadowMapSize: 1536, bloomMips: 4, taa: true, sharpness: 0.3, motionBlur: true,
    drsMinScale: .66, drsMaxScale: .94, bloomStrength: 0.5 },
  high: { label: 'HIGH', renderScale: .7, outputWidth: 2560, outputHeight: 1440,
    shadowMapSize: 1280, bloomMips: 4, taa: true, sharpness: 0.36, motionBlur: true,
    drsMinScale: .55, drsMaxScale: .76, bloomStrength: 0.42 },
  balanced: { label: 'BALANCED', renderScale: .59, outputWidth: 1920, outputHeight: 1080,
    shadowMapSize: 1024, bloomMips: 3, taa: false, sharpness: 0.42, motionBlur: false,
    drsMinScale: .46, drsMaxScale: .64, bloomStrength: 0.34 },
  performance: { label: 'PERFORMANCE', renderScale: .45, outputWidth: 1600, outputHeight: 900,
    shadowMapSize: 768, bloomMips: 3, taa: false, sharpness: 0.46, motionBlur: false,
    drsMinScale: .34, drsMaxScale: .5, bloomStrength: 0.26 },
  potato: { label: 'POTATO', renderScale: .4, outputWidth: 1024, outputHeight: 576,
    shadowMapSize: 512, bloomMips: 0, taa: false, sharpness: .32, motionBlur: false,
    drsMinScale: .3, drsMaxScale: .45, bloomStrength: 0 },
};

export const QUALITY_ORDER: readonly QualityPresetName[] = ['ultra4k', 'high', 'balanced', 'performance','potato'];
