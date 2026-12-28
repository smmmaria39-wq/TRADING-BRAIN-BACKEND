// ===============================================
// File: src/analysis/market/trend.analyser.js
// Purpose: Estimate trend direction and strength from caller-supplied validated features.
// ===============================================
export function analyseTrend({fastAverage,slowAverage,close,referenceClose}) {
 const v=[fastAverage,slowAverage,close,referenceClose].map(Number);if(!v.every(Number.isFinite)||v.some(x=>x<=0))throw new TypeError('Positive finite trend inputs are required.');const [fast,slow,last,prior]=v;let direction='NEUTRAL';if(fast>slow&&last>fast)direction='UPTREND';else if(fast<slow&&last<fast)direction='DOWNTREND';const strength=Math.abs(fast-slow)/slow;const momentum=(last-prior)/prior;return {direction,strength,momentum,features:{fastAverage:fast,slowAverage:slow,close:last,referenceClose:prior}};
}
export default analyseTrend;
