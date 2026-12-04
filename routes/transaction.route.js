'use strict';

const express = require('express');
const {
  uploadTransactionFile,
  fetchTransactionData,
} = require('../controllers/transaction.controller');
const authenticate = require('../middlewares/auth.middleware');
const authorize = require('../middlewares/role.middleware');
const upload = require('../middlewares/upload.middleware');
const { uploadLimiter } = require('../middlewares/rateLimiter');

const router = express.Router();

// Upload is restricted to superAdmin, authenticated, and rate-limited
router.post(
  '/transaction',
  authenticate,
  authorize(['superAdmin']),
  uploadLimiter,
  upload.single('file'),
  uploadTransactionFile
);
router.get('/transaction', authenticate, authorize(), fetchTransactionData);

module.exports = router;
