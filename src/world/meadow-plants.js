export function hash(x,y,k) {
  let n=Math.imul(x^Math.imul(y,374761393)^k,668265263);
  n=Math.imul(n^(n>>>13),1274126177);
  return ((n^(n>>>16))>>>0)/4294967296;
}
