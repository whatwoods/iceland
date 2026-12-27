import { MathUtils } from 'three';

// 近灯和湿地高光的着色器都有数量上限。多留一个候选，以它的距离为边界，
// 最后一盏接近边界时渐隐。互换次序的两帧都很暗，不必跨车道插值灯位。
export function lightSlots(count, radius = Infinity) {
  const list = Array.from({ length: count + 1 }, () => ({ d: radius }));
  return {
    list,
    clear() { for (const item of list) item.d = radius; },
    insert(d) {
      let i = count;
      const spare = list[i];
      if (!(d < spare.d)) return;
      while (i > 0 && list[i - 1].d > d) {
        list[i] = list[i - 1];
        i--;
      }
      list[i] = spare;
      spare.d = d;
      return spare;
    },
    weight(i, limit = count) {
      return MathUtils.smoothstep(list[limit].d - list[i].d, 0, 6);
    },
  };
}
