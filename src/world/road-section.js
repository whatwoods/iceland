export function profiledRoad(s) {
  const edge = s.edge;
  return !(edge.street || edge.access || edge.village || edge.attr[4] || edge.attr[5]);
}

export function smoothFraction(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

export function setRoadSection(out, s, center, grade, bank, fade, tilt) {
  const edge = s.edge,
    unpaved = !!edge.attr[2];
  const shoulder = edge.street || edge.access ? 0 : 0.85;
  out.center = center;
  out.half = s.half;
  out.shaped = fade > 0;
  out.shapeWeight = fade;
  out.grade = grade;
  out.crossfall = fade * ((unpaved ? 0.036 : 0.022) - bank) - tilt;
  out.shoulderFall = fade * (unpaved ? 0.052 : 0.064) - tilt;
  // 冰岛的柏油边几乎没有路肩，只有窄窄一条碎石就落到草里。
  const width = edge.highland ? 0.47 : unpaved ? 0.66 : edge.attr[0] === '1' ? 0.62 : 0.55;
  out.shoulder = shoulder + (width - shoulder) * fade;
  const uphill = smoothFraction((grade + 0.055) / 0.245);
  const drain = smoothFraction((grade + 0.072) / 0.115) * smoothFraction((.23 - grade) / .17);
  out.ditchDepth = (0.17 + 0.45 * uphill) * (edge.highland ? 0.62 : 1) * drain * fade;
  out.ditchWidth = (2.55 + 1.35 * uphill) * drain * fade;
  out.fillWidth = (4.0 + 2.25 * uphill + Math.min(4.75, Math.abs(grade) * (grade > 0 ? 21 : 12))) * fade;
  return out;
}

export function roadSurfaceHeight(section, offset) {
  const d = Math.abs(offset),
    h = section.center - section.crossfall * Math.min(d, section.half);
  return h - section.shoulderFall * Math.max(0, Math.min(section.shoulder, d - section.half));
}

// offset 从中心线量起。沟底位于沟宽的 48%，坡脚在 fillWidth 处与原地面相接。
export function vergeHeight(section, offset, naturalZ) {
  const d = Math.abs(offset),
    edge = section.half + section.shoulder;
  if (d <= edge) return roadSurfaceHeight(section, d);
  const u = d - edge,
    { ditchWidth, ditchDepth, fillWidth } = section;
  if (u >= fillWidth) return naturalZ;
  const shoulderZ = roadSurfaceHeight(section, edge);
  const bottom = ditchWidth * 0.48,
    lip = Math.max(0, section.grade) * ditchWidth * 0.23;
  if (u < bottom) return shoulderZ - (ditchDepth * u) / bottom;
  if (u < ditchWidth) return shoulderZ - ditchDepth + ((ditchDepth + lip) * (u - bottom)) / (ditchWidth - bottom);
  const t = (u - ditchWidth) / (fillWidth - ditchWidth);
  const edgeZ = shoulderZ + lip;
  const h = edgeZ + (naturalZ - edgeZ) * smoothFraction(t);
  // 陡坡侧给驶离路肩的车辆留出缓坡，再在坡脚接回山体。
  if (section.grade <= .07) return h;
  const ramp = Math.min(naturalZ, edgeZ + .35 * (u - ditchWidth));
  return h + (ramp - h) * smoothFraction((section.grade - .07) / .12) * smoothFraction((1 - t) * 4);
}
