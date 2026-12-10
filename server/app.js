import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import errorHandler from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import importRoutes from './routes/importRoutes.js';
import customerRoutes from './routes/customerRoutes.js';
import duplicateRoutes from './routes/duplicateRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import identityRoutes from './routes/identityRoutes.js';
import goldenRecordRoutes from './routes/goldenRecordRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import assignmentRoutes from './routes/assignmentRoutes.js';

dotenv.config();

const app = express();

// Security and logging
app.use(helmet());
app.use(morgan('dev'));
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/import', importRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/duplicates', duplicateRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/identities', identityRoutes);
app.use('/api/golden-records', goldenRecordRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/assignments', assignmentRoutes);

// Health check
app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'ClearMatch API' }));

// Error handler (must be last)
app.use(errorHandler);

export default app;
