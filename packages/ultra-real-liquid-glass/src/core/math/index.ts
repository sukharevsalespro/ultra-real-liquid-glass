export { GLASS_DEFAULTS, defaultBezel, defaultThickness } from './defaults';
export { edgeField, fieldGeometry } from './field';
export type { FieldGeometry, GlassShape } from './field';
export { EDGE_CLAMP, profileHeight, profileSlope } from './profiles';
export type { GlassProfile } from './profiles';
export {
  channelScales,
  displacementScale,
  isWithinQuantizationBudget,
  quantizationStep,
} from './quantize';
export { refractionAngle, refractionOffset } from './snell';
