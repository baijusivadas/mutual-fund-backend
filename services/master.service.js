'use strict';

const {
  FundHouse,
  MutualFund,
  NavHistory,
  StockExchange,
  StockSector,
  Stock,
  StockPrice,
} = require('../models');
const { getCache, setCache, delCache } = require('../utils/cache.util');
const crypto = require('crypto');

const FUND_HOUSES_CACHE_KEY = 'master:fund_houses';
const FUND_HOUSES_TTL = 600; // 10 minutes

// --- Mutual Funds ---

const createFundHouse = async (data) => {
  delCache(FUND_HOUSES_CACHE_KEY);
  return await FundHouse.create({ ...data, id: crypto.randomUUID() });
};

const getFundHouses = async () => {
  const cached = getCache(FUND_HOUSES_CACHE_KEY);
  if (cached) return cached;

  const result = await FundHouse.findAll({ include: [MutualFund] });
  setCache(FUND_HOUSES_CACHE_KEY, result, FUND_HOUSES_TTL);
  return result;
};

const createMutualFund = async (data) => {
  delCache(FUND_HOUSES_CACHE_KEY);
  return await MutualFund.create({ ...data, id: crypto.randomUUID() });
};

const getMutualFunds = async (filters = {}) => {
  return await MutualFund.findAll({
    where: filters,
    include: [FundHouse],
  });
};

const addNavHistory = async (fundId, navData) => {
  return await NavHistory.create({
    ...navData,
    mutual_fund_id: fundId,
    id: crypto.randomUUID(),
  });
};

const getNavHistory = async (fundId) => {
  return await NavHistory.findAll({
    where: { mutual_fund_id: fundId },
    order: [['nav_date', 'DESC']],
  });
};

// --- Stocks ---

const createStockExchange = async (data) => {
  return await StockExchange.create({ ...data, id: crypto.randomUUID() });
};

const getStockExchanges = async () => {
  return await StockExchange.findAll();
};

const createStock = async (data) => {
  return await Stock.create({ ...data, id: crypto.randomUUID() });
};

const getStocks = async (filters = {}) => {
  return await Stock.findAll({
    where: filters,
    include: [StockExchange, StockSector],
  });
};

module.exports = {
  createFundHouse,
  getFundHouses,
  createMutualFund,
  getMutualFunds,
  addNavHistory,
  getNavHistory,
  createStockExchange,
  getStockExchanges,
  createStock,
  getStocks,
};
