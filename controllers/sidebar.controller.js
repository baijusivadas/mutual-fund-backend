'use strict';

const db = require('../models');
const { getCache, setCache } = require('../utils/cache.util');
const { createControllerLogger } = require('../utils/logger');
const logger = createControllerLogger('sidebarController');

const SIDEBAR_CACHE_TTL_SECONDS = 600; // 10 minutes cache per role

const getSidebarItems = async (req, res, next) => {
  try {
    const userRole = req.user?.role || 'user';
    const cacheKey = `sidebar_items_${userRole}`;

    // Return cached sidebar if available
    const cachedItems = getCache(cacheKey);
    if (cachedItems) {
      return res.json(cachedItems);
    }

    // 1. Get the role ID
    const role = await db.roles.findOne({
      where: { name: userRole },
    });

    if (!role) {
      return res.status(404).json({ error: 'Role not found' });
    }

    // 2. Get sidebar items for this role
    const items = await db.sidebar_items.findAll({
      include: [
        {
          model: db.roles,
          where: { id: role.id },
          attributes: [],
          through: { attributes: [] },
        },
      ],
      where: { is_active: true },
      order: [['display_order', 'ASC']],
    });

    // Cache the role items in memory
    setCache(cacheKey, items, SIDEBAR_CACHE_TTL_SECONDS);

    res.json(items);
  } catch (err) {
    logger.error(`Get sidebar items error: ${err.message}`);
    next(err);
  }
};

module.exports = {
  getSidebarItems,
};
