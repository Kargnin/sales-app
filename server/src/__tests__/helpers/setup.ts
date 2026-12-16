import { afterAll } from 'vitest';
import { closeDatabase } from '../../db/connection.js';

afterAll(closeDatabase);
