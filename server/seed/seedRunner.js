import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import User from '../models/User.js';

const DEMO_USERS = [
  { name: 'Admin User', email: 'admin@clearmatch.in', password: 'ClearMatch@2024', role: 'Admin' },
  { name: 'Priya Reviewer', email: 'reviewer@clearmatch.in', password: 'ClearMatch@2024', role: 'Reviewer' },
  { name: 'Arun Reviewer', email: 'reviewer2@clearmatch.in', password: 'ClearMatch@2024', role: 'Reviewer' },
  { name: 'Meena Reviewer', email: 'reviewer3@clearmatch.in', password: 'ClearMatch@2024', role: 'Reviewer' },
  { name: 'Senior Reviewer', email: 'senior@clearmatch.in', password: 'ClearMatch@2024', role: 'Reviewer', isSenior: true },
  { name: 'Analyst User', email: 'analyst@clearmatch.in', password: 'ClearMatch@2024', role: 'Analyst' },
];

async function seedUsers() {
  for (const userData of DEMO_USERS) {
    const existing = await User.findOne({ email: userData.email });
    if (!existing) {
      await User.create(userData);
      console.log(`Created user: ${userData.email}`);
    } else {
      console.log(`User already exists: ${userData.email}`);
    }
  }
}

async function run() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to MongoDB');
    await seedUsers();
    console.log('Seed complete');
  } catch (err) {
    console.error('Seed error:', err);
  } finally {
    await mongoose.disconnect();
  }
}

run();
