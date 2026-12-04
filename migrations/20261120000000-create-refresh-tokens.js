'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('refresh_tokens', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      auth_user_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: { model: 'auth_users', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      token_hash: {
        type: Sequelize.STRING(64),
        allowNull: false,
      },
      expires_at: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      ip_address: {
        type: Sequelize.STRING(45),
        allowNull: true,
      },
      user_agent: {
        type: Sequelize.TEXT,
        allowNull: true,
      },
      created_at: {
        type: Sequelize.DATE,
        defaultValue: Sequelize.NOW,
      },
    });

    // Unique index on token_hash for fast lookup
    await queryInterface.addIndex('refresh_tokens', ['token_hash'], {
      unique: true,
      name: 'idx_refresh_tokens_hash',
    });

    // Index on auth_user_id for per-user queries (cleanup, logout-all)
    await queryInterface.addIndex('refresh_tokens', ['auth_user_id'], {
      name: 'idx_refresh_tokens_user',
    });

    // Index on expires_at for expired-token cleanup jobs
    await queryInterface.addIndex('refresh_tokens', ['expires_at'], {
      name: 'idx_refresh_tokens_expires',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('refresh_tokens');
  },
};
