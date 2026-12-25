export interface ChartConfig {
  type: 'line' | 'bar' | 'pie' | 'scatter' | 'area' | 'radar' | 'bubble' | 'waterfall' | 'treemap' | 'heatmap' | 'funnel' | 'combo' | 'boxplot' | 'stock' | 'sunburst' | 'gauge' | 'gantt';
  data: any[];
  xAxis?: string;
  yAxis?: string;
  colors?: string[];
  title?: string;
  legend?: boolean;
}

export const CHART_TYPE_DESCRIPTIONS: Record<ChartConfig['type'], string> = {
  line: 'Show trends over time',
  bar: 'Compare values across categories',
  pie: 'Show proportions of a whole',
  scatter: 'Display relationships between variables',
  area: 'Show cumulative totals over time',
  radar: 'Compare multiple variables',
  bubble: 'Three-dimensional data comparison',
  waterfall: 'Show sequential changes',
  treemap: 'Hierarchical data visualization',
  heatmap: 'Show data density with color',
  funnel: 'Visualize stages in a pipeline',
  combo: 'Dual-axis bars and line overlay',
  boxplot: 'Show statistical distribution (min, Q1, median, Q3, max)',
  stock: 'Candlestick/OHLC chart for financial data (Open, High, Low, Close)',
  sunburst: 'Hierarchical data in concentric rings',
  gauge: 'Dial indicator with min/max/current value and color zones',
  gantt: 'Timeline/schedule chart for project planning',
};
