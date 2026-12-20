/**
 * One icon for each component, all drawn for this app in one line style: strokes only, on a 24 by 24
 * grid. They are SVG path data, so the canvas, SVG export and the sidebar draw the same thing.
 */

/** A circle as path data, so that every icon is a single path. */
const ring = (x: number, y: number, r: number): string =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0z`;

export const ICONS: Readonly<Record<string, string>> = {
  client_web: 'M3 5h18v14H3zM3 9h18M6 7h.01M9 7h.01',
  client_mobile: 'M7 3h10v18H7zM11 18h2',
  client_iot: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
  client_third_party: 'M10 6H5v13h13v-5M14 5h5v5M19 5l-8 8',

  dns: `${ring(12, 12, 9)}M3 12h18M12 3c-5 5-5 13 0 18c5-5 5-13 0-18`,
  cdn: `${ring(12, 12, 3)}M12 3v6M12 15v6M4 7l5.5 3.5M14.5 13.5L20 17M20 7l-5.5 3.5M9.5 13.5L4 17`,
  load_balancer: 'M12 3v18M5 21v-5l7-7l7 7v5M10 5l2-2l2 2',
  api_gateway: 'M8 4H4v16h4M16 4h4v16h-4M8 12h8M13 9l3 3l-3 3',
  reverse_proxy: 'M4 8h15M16 5l3 3l-3 3M20 16H5M8 13l-3 3l3 3',
  waf: 'M12 3l8 3v6c0 5-4 8-8 9c-4-1-8-4-8-9V6z',
  rate_limiter: 'M5 18a9 9 0 1 1 14 0M12 14l4-5M12 14h.01',

  service: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5l8-4.5M12 12v9',
  monolith: 'M6 3h12v18H6zM6 9h12M6 15h12',
  serverless_fn: 'M6 4h3l8 16h2M12 10L6 20',
  worker: `${ring(12, 12, 4)}M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8`,
  scheduler: `${ring(12, 12, 9)}M12 7v5l4 2`,
  ml_service: `${ring(5, 6, 2)}${ring(5, 18, 2)}${ring(19, 12, 2)}M7 7l10 4M7 17l10-4`,

  db_sql: 'M3 5h18v14H3zM3 10h18M3 14.5h18M9 10v9',
  db_document: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  db_wide_column: 'M3 5h18v14H3zM8 5v14M14 5v14',
  db_key_value: `${ring(7, 12, 4)}M11 12h10M17 12v4M21 12v3`,
  db_graph: `${ring(6, 7, 2)}${ring(18, 7, 2)}${ring(12, 18, 2)}M8 7h8M7 9l4 7M17 9l-4 7`,
  db_timeseries: 'M4 4v16h16M7 15l4-5l3 3l5-6',
  db_search: `${ring(10, 10, 6)}M14.5 14.5L21 21`,
  db_vector: 'M5 19V4M5 19h15M5 19L16 8M11 8h5v5',
  object_store: 'M4 6h16l-2 14H6zM4 6c0-3 16-3 16 0',
  data_warehouse: 'M3 10l9-6l9 6v10H3zM7 20v-7h10v7M7 16.5h10',
  file_system: 'M3 6h6l2 3h10v10H3z',

  cache: 'M13 3L5 14h6l-1 7l9-12h-6z',

  queue: 'M3 8h18v8H3zM9 8v8M15 8v8',
  pubsub_topic: 'M4 12h16M11 12l8-7M11 12l8 7M4 9v6',
  stream_log: 'M3 8h14v8H3zM7.5 8v8M12.5 8v8M19 12h3',
  event_bus: 'M3 12h18M7 12V6M12 12v6M17 12V6',
  dead_letter_queue: 'M3 6h18v12H3zM9 9l6 6M15 9l-6 6',
  notification_service: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',

  auth_service: 'M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3',
  service_discovery: `${ring(12, 12, 9)}M15.5 8.5l-2 5l-5 2l2-5z`,
  config_store: 'M4 7h10M18 7h2M16 5v4M4 17h4M12 17h8M10 15v4',
  coordination: `${ring(12, 5, 2)}${ring(5, 18, 2)}${ring(19, 18, 2)}M11 7l-5 9M13 7l5 9M7 18h10`,
  monitoring: 'M3 12h4l3-8l4 16l3-8h4',
  logging: 'M5 6h14M5 10h9M5 14h14M5 18h7',
  secrets: `${ring(12, 12, 3)}M4 5h16v14H4zM12 15v2M7 19v2M17 19v2`,

  region: `M12 21c-4-5-7-8-7-11a7 7 0 0 1 14 0c0 3-3 6-7 11z${ring(12, 10, 2)}`,
  availability_zone: 'M4 4h6v16H4zM14 4h6v16h-6z',
  vpc: 'M7 18a4 4 0 0 1 0-8a5 5 0 0 1 10-1a4.5 4.5 0 0 1 0 9z',
  cluster: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  shard_group: `${ring(12, 12, 9)}M12 3v9l7.5 5`,

  sticky_note: 'M5 4h14v11l-5 5H5zM19 15h-5v5',
  callout: 'M4 5h16v11h-9l-5 4v-4H4z',
  capacity_box: 'M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01',
  legend: 'M4 6h3M10 6h10M4 12h3M10 12h10M4 18h3M10 18h10',
  step_badge: `${ring(12, 12, 9)}M10 9l2.5-1.5V17`,
};
