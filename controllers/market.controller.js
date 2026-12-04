'use strict';

const MarketService = require('../services/market.service');
const { sendSuccess } = require('../utils/responseHelper');

const getIndices = async (req, res) => {
  const data = await MarketService.getIndices();
  return res.json({
    status: 'success',
    success: true,
    data,
    indices: data,
    message: 'Market indices retrieved successfully',
  });
};

const getQuote = async (req, res) => {
  const { symbol } = req.params;
  const quote = await MarketService.getQuote(symbol);
  return sendSuccess(res, quote, `Quote for ${symbol} retrieved successfully`);
};

const getNews = async (req, res) => {
  const news = await MarketService.getNews();
  return res.json({
    status: 'success',
    success: true,
    data: news,
    news: news.map((item) => ({
      id: item.id,
      title: item.headline,
      link: item.url,
      source: item.source,
      pubDate: item.timestamp,
      timeAgo: 'Today',
      sentiment: 'neutral',
      direction: 'flat',
      category: item.category,
      isLive: true,
    })),
    category: req.query.category || 'nse',
    cached: false,
    lastUpdated: new Date().toISOString(),
    source: 'BrickWealth Market Feed',
    message: 'Market news retrieved successfully',
  });
};

module.exports = {
  getIndices,
  getQuote,
  getNews,
  getLiveIndices: () => MarketService.getIndices(),
  handleGetIndices: getIndices,
};
