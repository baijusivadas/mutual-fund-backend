'use strict';

const express = require('express');
const router = express.Router();
const marketController = require('../controllers/market.controller');
const authenticate = require('../middlewares/auth.middleware');

// Protect market feeds and live quotes for authenticated sessions
router.use(authenticate);

router.get('/market/indices', marketController.getIndices);
router.get('/market/quote/:symbol', marketController.getQuote);
router.get('/market/news', marketController.getNews);

module.exports = router;
