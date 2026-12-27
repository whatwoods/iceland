// 街灯、车位和行道树共用同一街道采集范围。
export function streetRangeAt(x, y, tier) {
  return (x - 358000) ** 2 + (y - 407500) ** 2 < 5900 ** 2 ? (tier ? 280 : 216) : 320;
}

export const plantingMargin = 96 + 12;

// 草格、树木都把本帧可见的实例连续排在数组前端。只上传这些元素，留空的后半段由绘制数量裁掉。
export function uploadInstances(attribute, count) {
  if (!count) return;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count*attribute.itemSize);
  attribute.needsUpdate = true;
}

// 车辆越过 192 米格的边界后再留 12 米生成时间。计算物件到最近未登记它的
// 地块的距离，作为固定的淡出终点。院子归属房屋，城郊交界按各格采集范围判断。
// 第三圈最近处在 3 × 192 − 96 − 108 = 372 米外，只需检查周围两圈。
export function windowReach(px, py, tier, homeX = px, homeY = py, range = 0) {
  const cx = Math.round(px / 192) * 192, cy = Math.round(py / 192) * 192;
  let limit = 372 ** 2;
  for (let ty = cy - 384; ty <= cy + 384; ty += 192) {
    const dy = Math.max(0, Math.abs(py - ty) - plantingMargin);
    if (dy * dy >= limit) continue;
    for (let tx = cx - 384; tx <= cx + 384; tx += 192) {
      const dx = Math.max(0, Math.abs(px - tx) - plantingMargin);
      const d2 = dx * dx + dy * dy;
      if (d2 >= limit) continue;
      const r = range || streetRangeAt(tx, ty, tier);
      if ((homeX - tx) ** 2 + (homeY - ty) ** 2 >= r * r) limit = d2;
    }
  }
  return Math.max(1, Math.sqrt(limit));
}
