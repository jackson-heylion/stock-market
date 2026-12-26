/**
 * @typedef {{ date: string, value: number }} ValueAtClose
 * @typedef {{ id: string, name: string, points: ValueAtClose[], calendar?: string[] }} ReturnInput
 */

/**
 * 各条曲线在第一个共同收盘日归零，期末采用最后一个共同交易日。缺失收盘价留空。
 * @param {ReturnInput[]} inputs
 * @param {number} tradingDays
 */
export function compareReturns(inputs, tradingDays) {
 const series = inputs.map(input => {
  const values = new Map(input.points
   .filter(point => /^\d{4}-\d{2}-\d{2}$/.test(point.date) && Number.isFinite(point.value) && point.value > 0)
   .map(point => [point.date, point.value]));
  return {...input, values};
 });
 if (series.length < 2) return null;
 const dates = [...new Set(series.flatMap(input => [...input.values.keys(), ...(input.calendar || [])]))].sort().slice(-tradingDays);
 const common = dates.filter(date => series.every(input => input.values.has(date)));
 if (common.length < 2) return null;
 const start = common[0], end = common[common.length - 1];
 const displayedDays = dates.filter(date => date >= start && date <= end);

 return {
  start, end, observations: common.length,
  series: series.map(input => {
   const base = input.values.get(start);
   let peak = base, drawdown = 0;
   const points = displayedDays.map(date => {
    const value = input.values.get(date);
    if (value === undefined) return {date, value: null};
    peak = Math.max(peak, value);
    drawdown = Math.min(drawdown, (value / peak - 1) * 100);
    return {date, value: (value / base - 1) * 100};
   });
   return {id: input.id, name: input.name, points, change: (input.values.get(end) / base - 1) * 100, drawdown};
  }),
 };
}
