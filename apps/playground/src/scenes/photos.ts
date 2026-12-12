import beach from './photos/beach.jpg';
import evening from './photos/evening.jpg';

export const PHOTOS = {
  evening: { url: evening, file: 'evening.jpg' },
  photo: { url: beach, file: 'beach.jpg' },
} as const;
