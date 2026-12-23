// Every publishable format per platform and the video spec it needs.
// aspect: vertical 9:16 | landscape 16:9 | square 1:1
export const FORMATS = {
  facebook: {
    label: 'Facebook Page',
    formats: {
      reel:  { label: 'Reel',          aspect: 'vertical',  minSec: 3, maxSec: 90 },
      video: { label: 'Feed video',    aspect: 'landscape', maxSec: 4 * 3600 },
      square:{ label: 'Square video',  aspect: 'square',    maxSec: 4 * 3600 },
      story: { label: 'Story',         aspect: 'vertical',  minSec: 3, maxSec: 60 },
    },
  },
  instagram: {
    label: 'Instagram',
    formats: {
      reel:  { label: 'Reel',  aspect: 'vertical', minSec: 3, maxSec: 15 * 60 },
      story: { label: 'Story', aspect: 'vertical', minSec: 3, maxSec: 60 },
    },
  },
  threads: {
    label: 'Threads',
    formats: {
      video: { label: 'Video post', aspect: 'vertical', maxSec: 5 * 60 },
    },
  },
  youtube: {
    label: 'YouTube',
    formats: {
      short: { label: 'Short',         aspect: 'vertical',  maxSec: 180 },
      video: { label: 'Regular video', aspect: 'landscape', maxSec: 12 * 3600 },
    },
  },
  snapchat: {
    label: 'Snapchat',
    formats: {
      spotlight: { label: 'Spotlight', aspect: 'vertical', minSec: 5, maxSec: 60 },
      story:     { label: 'Story',     aspect: 'vertical', maxSec: 60 },
    },
  },
};

export const SIZES = {
  vertical:  { w: 1080, h: 1920 },
  landscape: { w: 1920, h: 1080 },
  square:    { w: 1080, h: 1080 },
};
