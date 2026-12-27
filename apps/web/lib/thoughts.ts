/**
 * One for each day of the month.
 *
 * shortcut: a fixed list, the same every month. The old app asked the model for a new one
 * each day; do that again once there is a paid key.
 */
const THOUGHTS = [
  "Small Kindnesses Travel Further Than You Think",
  "Rest Is Part Of The Work",
  "Ask One More Question Before You Answer",
  "Tea Tastes Better When Somebody Else Makes It",
  "Call The Person You Just Thought Of",
  "A Slow Morning Can Still Be A Good One",
  "Half Finished Is Further Than Not Started",
  "The Plant You Water Is The One That Grows",
  "Say Thank You While They Can Still Hear It",
  "Today's Worry Is Rarely Next Year's Story",
  "Old Photographs Get Better Every Year",
  "You Are Allowed To Change Your Mind",
  "Walk First, Decide Afterwards",
  "Good Neighbours Begin With Good Morning",
  "Nobody Remembers The Dust, Only The Visit",
  "Learn One New Word And Use It By Evening",
  "The Second Try Knows What The First Did Not",
  "Share The Recipe And The Dish Lives Longer",
  "A Short Letter Beats A Long Silence",
  "Look Up, The Sky Changed While You Were Busy",
  "Patience Is Also A Way Of Moving",
  "Laugh Early, It Saves Time",
  "Listen For What Is Not Being Said",
  "Leave A Little Room In Every Day",
  "What You Repeat Becomes Easy",
  "Being Early Is A Gift To Yourself",
  "A Clear No Is Kinder Than A Vague Yes",
  "Let The Music Finish",
  "Every Expert Once Asked Where To Begin",
  "Put The Phone Down For One Good Meal",
  "Count What Went Right Before You Sleep",
];

export const thoughtFor = (day: Date) => THOUGHTS[day.getDate() - 1];
