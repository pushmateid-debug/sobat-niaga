import { summarizeProductReviews, formatProductScore } from './productReviewSummary';

test('summarizes only valid product ratings and formats Indonesian scores', () => {
  const result = summarizeProductReviews([{ rating: 5 }, { rating: 5 }, { rating: 4 }, { rating: 9 }]);
  expect(result.count).toBe(3);
  expect(result.average).toBe(4.7);
  expect(result.label).toBe('Sangat Baik');
  expect(result.distribution.map(item => item.count)).toEqual([2, 1, 0, 0, 0]);
  expect(formatProductScore(result.average)).toBe('4,7');
});

test('handles empty ratings and quality boundaries', () => {
  expect(summarizeProductReviews([]).label).toBe('Belum ada ulasan');
  for (const [ratings, label] of [
    [[5], 'Sempurna'], [[4, 5], 'Sangat Baik'], [[4], 'Baik'],
    [[3], 'Cukup / Perlu Dicek'], [[2], 'Buruk / Bermasalah']
  ]) {
    expect(summarizeProductReviews(ratings.map(rating => ({ rating }))).label).toBe(label);
  }
});
