export type Tier = 'ultra' | 'high' | 'balanced' | 'performance';

export class CapabilityProbe {
  static run(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      powerPreference: 'high-performance', antialias: true, alpha: false,
    }) ?? canvas.getContext('webgl2');
    const ext = gl?.getExtension('EXT_texture_filter_anisotropic');
    const maxAnisotropy = gl && ext ? Number(gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1;
    const maxTextureSize = gl ? Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) : 0;
    const float = !!gl?.getExtension('EXT_color_buffer_float');
    const halfFloat = !!gl?.getExtension('EXT_color_buffer_half_float');
    const hdrTargets = float || halfFloat;
    const samples: Int32Array | null = gl && hdrTargets
      ? gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) : null;
    const debug = gl?.getExtension('WEBGL_debug_renderer_info');
    const gpu = gl && debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : '';
    const software = /swiftshader|llvmpipe|software rasterizer/i.test(gpu);
    const integrated = /intel|radeon\(tm\) graphics|adreno|mali|apple gpu/i.test(gpu);
    const cores = navigator.hardwareConcurrency || 2;
    const tier: Tier = software || !hdrTargets || maxTextureSize < 8192 || cores < 4 ? 'performance'
      : integrated || /RTX 3050/i.test(gpu) ? 'balanced'
      : maxTextureSize >= 16384 && maxAnisotropy >= 16 && cores >= 12 ? 'ultra'
      : maxTextureSize >= 16384 && cores >= 8 ? 'high' : 'balanced';
    const viewport = gl?.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | undefined;
    const buffer = gl ? Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) : 0;
    return {
      gl, webgl2: !!gl, maxTextureSize, maxAnisotropy, float, halfFloat, hdrTargets, tier,
      devicePixelRatio: window.devicePixelRatio || 1,
      maxWidth: Math.min(buffer, maxTextureSize, viewport?.[0] ?? 0),
      maxHeight: Math.min(buffer, maxTextureSize, viewport?.[1] ?? 0),
      dprCap: tier === 'performance' ? 1 : tier === 'balanced' ? 1.5 : 2,
      shadows: !software && maxTextureSize >= 2048,
      msaa: !!samples?.includes(4) && tier !== 'performance',
    };
  }
}

export type Capabilities = ReturnType<typeof CapabilityProbe.run>;
