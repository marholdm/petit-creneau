import { MeshDepthMaterial, RGBADepthPacking, Vector2, Vector3, type Material } from 'three';

/**
 * Découpe façon maison de poupée : les maisons, arbres et lampadaires qui cacheraient la rue
 * sont coupés à l'horizontale, au ras du sol, et repoussent quand on s'éloigne.
 *
 * Chaque bâtiment porte l'attribut aC (centre x, centre z, hauteur), pour être coupé d'un bloc.
 */
export const cut = {
  uFocus: { value: new Vector2() },
  /** Axe de la rue, demi-longueur et rayon de la zone à garder visible. */
  uAxis: { value: new Vector2(1, 0) },
  uHalf: { value: 10 },
  uRadius: { value: 9 },
  uCam: { value: new Vector3(0, 1, 0) },
  uOn: { value: 1 },
};

const VERT = `
#ifndef USE_INSTANCING
  attribute vec3 aC;
#endif
uniform vec2 uFocus; uniform vec2 uAxis; uniform float uHalf; uniform float uRadius; uniform vec3 uCam; uniform float uOn;
varying float vCutY; varying float vWorldY;
float streetDist(vec2 p){ vec2 g = p - uFocus; float t = clamp(dot(g, uAxis), -uHalf, uHalf); return length(g - uAxis * t); }
float cutHeight(vec3 c){
  if (uOn < 0.5) return 1e3;
  vec2 n = uCam.xz - 0.86 * uAxis * dot(uCam.xz, uAxis);
  float side = dot(c.xy - uFocus, normalize(n + vec2(1e-5)));
  // Du pied au sommet, projeté au sol dans l'axe du regard : passe-t-il devant la rue ?
  vec2 reach = -uCam.xz * (c.z / max(uCam.y, 0.05));
  float d = 1e3;
  for (int i = 0; i < 5; i++) d = min(d, streetDist(c.xy + reach * (float(i) / 4.0)));
  float open = max(smoothstep(uRadius, uRadius + 5.0, d), 1.0 - smoothstep(2.5, 4.5, side));
  return (c.z > 4.5 ? 1.08 : 0.55) + open * open * (c.z + 9.0);
}`;
const FRAG = 'varying float vCutY; varying float vWorldY;';

export function withCutaway<T extends Material>(m: T): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, cut);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT}`).replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 cwp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        cwp = instanceMatrix * cwp;
        vCutY = cutHeight(vec3(instanceMatrix[3].xz, 4.2));
      #else
        vCutY = cutHeight(aC);
      #endif
      vWorldY = (modelMatrix * cwp).y;`,
    );
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vWorldY > vCutY) discard;');
  };
  m.customProgramCacheKey = () => `cut-${m.type}`;
  return m;
}
/** Les parties coupées ne projettent pas d'ombre. */
export const cutDepth = (): MeshDepthMaterial => withCutaway(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));
