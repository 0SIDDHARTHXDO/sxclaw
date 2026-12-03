exports.allocate = (total, weights) => {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new TypeError('total must be a nonnegative safe integer');
  }
  if (!Array.isArray(weights)) {
    throw new TypeError('weights must be an array');
  }
  if (weights.length === 0) {
    throw new TypeError('weights must not be empty');
  }

  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i];
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw new TypeError('weights must be finite nonnegative numbers');
    }
    sum += w;
  }
  if (!(sum > 0)) {
    throw new TypeError('weights must have a positive sum');
  }

  const n = weights.length;
  const shares = new Array(n);
  const remainders = new Array(n);
  let allocated = 0;

  for (let i = 0; i < n; i++) {
    const exact = (total * weights[i]) / sum;
    const base = Math.floor(exact);
    shares[i] = base;
    remainders[i] = exact - base;
    allocated += base;
  }

  let leftover = total - allocated;

  const order = [];
  for (let i = 0; i < n; i++) order.push(i);
  order.sort((a, b) => {
    if (remainders[b] !== remainders[a]) return remainders[b] - remainders[a];
    return a - b;
  });

  for (let k = 0; k < leftover; k++) {
    shares[order[k]] += 1;
  }

  return shares;
};
