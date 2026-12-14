import { describe, expect, it } from '@jest/globals';
import { isPlausibleName } from '../protection/validators';

describe('isPlausibleName', () => {
  it.each([
    'Aishwarya Pratap', 'Shreya', 'Christopher Nolan', 'Krishna Murthy', 'Dhruv Bhatt',
    'Srinivas', 'Venkatraman', 'Harshvardhan', 'Lakshmi Narayan', 'Strauss', 'Mary-Anne O\'Neil',
    'J. K. Rowling', 'Ng Li', 'Jörg Müller', 'Rhythm', 'Lynn', 'Schmidt', 'Mukhtar Ansari',
    'राहुल शर्मा', 'Иван Петров', 'Sandhya', 'Prabhjot Singh',
  ])('accepts %s', (n) => expect(isPlausibleName(n)).toBe(true));

  it.each([
    'xyz', 'xyzxc', 'abcd', 'bcdfg', 'Rahul xyz', 'qwrtp', 'bc', 'asdfghj', 'mnbvc', 'tkrmn', 'Ramesh cdefg',
  ])('rejects %s', (n) => expect(isPlausibleName(n)).toBe(false));
});
