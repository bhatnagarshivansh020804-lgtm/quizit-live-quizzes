// Run: npm run test:parser
import { parseMcqText, tableToQuestions, partsToQuestions } from '../public/js/mcq-parser.js';
import assert from 'node:assert/strict';

let failed = 0;
function test(name, text, check) {
  const res = parseMcqText(text);
  try {
    check(res.questions, res);
    console.log('✓', name);
  } catch (err) {
    failed++;
    console.log('✗', name);
    console.log('  ', err.message);
    console.log(JSON.stringify(res.questions, null, 1).slice(0, 2500));
  }
}

test('options on own lines + Answer line', `
General Knowledge Test
Time: 20 minutes

1. What is the capital of France?
A. Berlin
B. Madrid
C. Paris
D. Rome
Answer: C

2. Which gas do plants absorb from the
atmosphere during photosynthesis?
A. Oxygen
B. Carbon dioxide
C. Nitrogen
D. Hydrogen
Ans: B
Explanation: Plants take in CO2 and release oxygen.
`, (qs) => {
  assert.equal(qs.length, 2);
  assert.equal(qs[0].text, 'What is the capital of France?');
  assert.deepEqual(qs[0].options, ['Berlin', 'Madrid', 'Paris', 'Rome']);
  assert.deepEqual(qs[0].correct, [2]);
  assert.equal(qs[1].text, 'Which gas do plants absorb from the atmosphere during photosynthesis?');
  assert.deepEqual(qs[1].correct, [1]);
  assert.match(qs[1].explanation, /CO2/);
});

test('inline (a)(b)(c)(d) options + answer key at end', `
Q1. 2 + 2 = ? (a) 3 (b) 4 (c) 5 (d) 6
Q2. Largest planet in our solar system?
(a) Earth (b) Mars (c) Jupiter (d) Venus
Q3. Water boils at (at sea level)
(a) 90°C (b) 100°C
(c) 110°C (d) 120°C

Answer Key
1. b 2. c 3. b
`, (qs) => {
  assert.equal(qs.length, 3);
  assert.equal(qs[0].text, '2 + 2 = ?');
  assert.deepEqual(qs[0].options, ['3', '4', '5', '6']);
  assert.deepEqual(qs[0].correct, [1]);
  assert.deepEqual(qs[1].correct, [2]);
  assert.deepEqual(qs[2].options, ['90°C', '100°C', '110°C', '120°C']);
  assert.deepEqual(qs[2].correct, [1]);
});

test('a) style, starred correct option, multi answer', `
1) Which of these are prime numbers?
a) 2
b) 4
c) 7
d) 9
Answer: a, c
2) The chemical symbol of Gold is
a) Ag
b) Au *
c) Gd
d) Go
`, (qs) => {
  assert.equal(qs.length, 2);
  assert.equal(qs[0].type, 'multi');
  assert.deepEqual(qs[0].correct, [0, 2]);
  assert.deepEqual(qs[1].options, ['Ag', 'Au', 'Gd', 'Go']);
  assert.deepEqual(qs[1].correct, [1]);
});

test('statements inside a question, numeric (1)(2) options', `
14. Consider the following statements:
1. The Sun is a star.
2. The Moon is a planet.
Which of the statements given above is/are correct?
(a) 1 only
(b) 2 only
(c) Both 1 and 2
(d) Neither 1 nor 2
Answer: (a)
15. What is 10 x 10?
(1) 10 (2) 100 (3) 1000 (4) 1
Ans: (2)
`, (qs) => {
  assert.equal(qs.length, 2);
  assert.match(qs[0].text, /^Consider the following statements:\n1\. The Sun is a star\.\n2\. The Moon is a planet\.\nWhich/);
  assert.equal(qs[0].options.length, 4);
  assert.deepEqual(qs[0].correct, [0]);
  assert.deepEqual(qs[1].options, ['10', '100', '1000', '1']);
  assert.deepEqual(qs[1].correct, [1]);
});

test('true/false and text answers', `
1. The Earth is flat.
A. True
B. False
Answer: B
2. Light travels faster than sound.
Answer: True
3. Who wrote "Hamlet"?
Answer: William Shakespeare
4. Which is a mammal?
A. Shark
B. Dolphin
C. Trout
Answer: Dolphin
`, (qs) => {
  assert.equal(qs.length, 4);
  assert.equal(qs[0].type, 'truefalse');
  assert.deepEqual(qs[0].correct, [1]);
  assert.equal(qs[1].type, 'truefalse');
  assert.deepEqual(qs[1].correct, [0]);
  assert.equal(qs[2].type, 'short');
  assert.deepEqual(qs[2].accepted, ['William Shakespeare']);
  assert.deepEqual(qs[3].correct, [1]);
});

test('Question N: prefix, page noise, key table', `
Question 1: Which language runs in a web browser?
A) Java B) C C) Python D) JavaScript
Page 1 of 2
Question 2: What does CPU stand for?
A) Central Process Unit
B) Central Processing Unit
C) Computer Personal Unit
D) Central Processor Utility
2
Answers
1 2
D B
`, (qs) => {
  assert.equal(qs.length, 2);
  assert.deepEqual(qs[0].options, ['Java', 'C', 'Python', 'JavaScript']);
  assert.deepEqual(qs[0].correct, [3]);
  assert.deepEqual(qs[1].correct, [1]);
});

test('unnumbered questions', `
What colour is the sky on a clear day?
a. Green
b. Blue
c. Red

Which animal is known as the king of the jungle?
a. Lion
b. Tiger
c. Elephant
Answer: a
`, (qs) => {
  assert.equal(qs.length, 2);
  assert.equal(qs[0].text, 'What colour is the sky on a clear day?');
  assert.deepEqual(qs[0].options, ['Green', 'Blue', 'Red']);
  assert.equal(qs[1].text, 'Which animal is known as the king of the jungle?');
  assert.deepEqual(qs[1].correct, [0]);
});

test('options that wrap onto the next line', `
1. Which statement about photosynthesis is right?
A. It happens only at night and needs
no sunlight at all
B. It turns light energy into chemical energy
C. It only happens in animals
Answer: B
`, (qs) => {
  assert.equal(qs.length, 1);
  assert.equal(qs[0].options[0], 'It happens only at night and needs no sunlight at all');
  assert.deepEqual(qs[0].correct, [1]);
});

test('pairs-only key line without heading, dash style', `
1. Red planet?
(A) Mars (B) Venus (C) Earth (D) Pluto
2. H2O is
(A) Salt (B) Water (C) Air (D) Fire
3. 5 x 3 =
(A) 8 (B) 2 (C) 15 (D) 53
1-A 2-B 3-C
`, (qs) => {
  assert.equal(qs.length, 3);
  assert.deepEqual(qs.map((q) => q.correct[0]), [0, 1, 2]);
});

test('does not treat "Answer the following" as an answer', `
Answer the following questions.
1. Pick the odd one out.
A. Apple
B. Banana
C. Carrot
Answer: C
`, (qs) => {
  assert.equal(qs.length, 1);
  assert.deepEqual(qs[0].correct, [2]);
});

function testTable(name, rows, check) {
  const res = tableToQuestions(rows);
  try {
    assert.ok(res, 'table was not recognised');
    check(res.questions);
    console.log('✓', name);
  } catch (err) {
    failed++;
    console.log('✗', name, '\n  ', err.message);
    console.log(JSON.stringify(res?.questions, null, 1)?.slice(0, 2000));
  }
}

testTable('spreadsheet with header row', [
  ['S.No', 'Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Answer', 'Explanation'],
  ['1', 'Capital of India?', 'Mumbai', 'New Delhi', 'Kolkata', 'Chennai', 'B', 'Since 1931'],
  ['2', 'Which are even?', '2', '3', '4', '', 'A, C', ''],
  ['3', 'Fastest land animal', 'Cheetah', 'Horse', 'Lion', 'Deer', 'Cheetah', ''],
  ['4', 'Who painted the Mona Lisa?', '', '', '', '', 'Leonardo da Vinci', ''],
], (qs) => {
  assert.equal(qs.length, 4);
  assert.deepEqual(qs[0].correct, [1]);
  assert.equal(qs[0].explanation, 'Since 1931');
  assert.equal(qs[1].type, 'multi');
  assert.deepEqual(qs[1].options, ['2', '3', '4']);
  assert.deepEqual(qs[1].correct, [0, 2]);
  assert.deepEqual(qs[2].correct, [0]);
  assert.equal(qs[3].type, 'short');
  assert.deepEqual(qs[3].accepted, ['Leonardo da Vinci']);
});

testTable('table without header, numeric answer', [
  ['1', 'Largest ocean?', 'Atlantic', 'Pacific', 'Indian', 'Arctic', '2'],
  ['2', 'H2O is', 'Water', 'Salt', 'Sugar', 'Oil', '1'],
  ['3', '7 x 6 =', '42', '36', '48', '49', '1'],
], (qs) => {
  assert.equal(qs.length, 3);
  assert.equal(qs[0].text, 'Largest ocean?');
  assert.deepEqual(qs[0].correct, [1]);
  assert.deepEqual(qs[2].correct, [0]);
});

test('OCR-style text with stray spacing', `
Q 1. Which is the smallest prime number?
(a) 0   (b) 1   (c) 2   (d) 3
Ans. (c)
Q 2. The longest river in the world is
A) Amazon  B) Nile  C) Ganga  D) Yangtze
Answer- B
`, (qs) => {
  assert.equal(qs.length, 2);
  assert.deepEqual(qs[0].options, ['0', '1', '2', '3']);
  assert.deepEqual(qs[0].correct, [2]);
  assert.deepEqual(qs[1].correct, [1]);
});

test('section heading after an answer is not an explanation', `
1. Pick the vowel.
A. b
B. e
Answer: B
Section B:
2. Pick the even number.
A. 3
B. 8
Answer: B
`, (qs) => {
  assert.equal(qs.length, 2);
  assert.equal(qs[0].explanation, '');
  assert.deepEqual(qs[1].correct, [1]);
});

const mixed = partsToQuestions([
  { kind: 'text', text: '1. First?\nA. x\nB. y\nAnswer: A' },
  { kind: 'table', rows: [['Question', 'A', 'B', 'Answer'], ['Second?', 'p', 'q', 'B']] },
  { kind: 'text', text: '3. Third?\n(a) m (b) n\nAns: b' },
]);
try {
  assert.deepEqual(mixed.questions.map((q) => q.text), ['First?', 'Second?', 'Third?']);
  assert.deepEqual(mixed.questions.map((q) => q.correct[0]), [0, 1, 1]);
  console.log('✓ document with text + table + text keeps order');
} catch (err) { failed++; console.log('✗ mixed parts', err.message); }

console.log(failed ?`\n${failed} test(s) failed` : '\nAll parser tests passed');
process.exit(failed ? 1 : 0);
