/**
 * The built-in problems, gathered by what they are about, so that a list of 52 can be browsed. A problem keeps
 * its own tags (what makes it hard); a topic is the one shelf it sits on. Every built-in problem is on exactly
 * one shelf, and a test fails when a new problem is added without one.
 */
import { DIFFICULTIES, type Problem } from './problems.ts';

export const TOPICS = [
  'commerce',
  'social',
  'messaging',
  'location',
  'media',
  'storage',
  'infrastructure',
  'data',
] as const;
export type Topic = (typeof TOPICS)[number];

const SHELVES: Record<Topic, readonly string[]> = {
  commerce: [
    'airbnb',
    'amazon',
    'digital-wallet',
    'flash-sale',
    'online-auction',
    'payment-system',
    'robinhood',
    'stock-exchange',
    'ticketmaster',
  ],
  social: ['fb-news-feed', 'fb-post-search', 'instagram', 'linkedin', 'news-aggregator', 'reddit', 'twitter'],
  messaging: [
    'fb-live-comments',
    'gmail',
    'google-calendar',
    'google-docs',
    'notification-system',
    'online-chess',
    'slack',
    'whatsapp',
  ],
  location: ['google-maps', 'local-delivery-service', 'strava', 'tinder', 'uber', 'yelp'],
  media: ['netflix', 'spotify', 'youtube', 'zoom'],
  storage: ['bitly', 'distributed-cache', 'dropbox', 'key-value-store', 'pastebin'],
  infrastructure: [
    'chatgpt',
    'job-scheduler',
    'leetcode',
    'message-queue',
    'rate-limiter',
    'unique-id-generator',
    'web-crawler',
  ],
  data: [
    'ad-click-aggregator',
    'leaderboard',
    'metrics-monitoring',
    'price-tracking-service',
    'typeahead',
    'youtube-top-k',
  ],
};

const SHELF_OF = new Map<string, Topic>(
  TOPICS.flatMap((topic) => SHELVES[topic].map((id) => [id, topic] as const)),
);

/** The shelf a problem is on. A problem of someone's own that is not on one reads as infrastructure. */
export const topicOf = (problem: Pick<Problem, 'id'>): Topic => SHELF_OF.get(problem.id) ?? 'infrastructure';

export const isShelved = (id: string): boolean => SHELF_OF.has(id);

export interface Shelf {
  topic: Topic;
  problems: Problem[];
}

/** The problems by topic, in the order of {@link TOPICS}; within a topic the easy ones come first. Empty shelves are left out. */
export function byTopic(problems: readonly Problem[]): Shelf[] {
  const level = (problem: Problem) => DIFFICULTIES.indexOf(problem.difficulty);
  return TOPICS.map((topic) => ({
    topic,
    problems: problems
      .filter((problem) => topicOf(problem) === topic)
      .sort((a, b) => level(a) - level(b) || a.title.localeCompare(b.title)),
  })).filter((shelf) => shelf.problems.length > 0);
}
