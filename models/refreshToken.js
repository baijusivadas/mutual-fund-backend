module.exports = (sequelize, DataTypes) => {
  const refreshToken = sequelize.define(
    'refresh_tokens',
    {
      id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
      auth_user_id: { type: DataTypes.UUID, allowNull: false },
      token_hash: { type: DataTypes.STRING(64), allowNull: false },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      ip_address: { type: DataTypes.STRING(45), allowNull: true },
      user_agent: { type: DataTypes.TEXT, allowNull: true },
      created_at: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    },
    { tableName: 'refresh_tokens', timestamps: false }
  );

  refreshToken.associate = (models) => {
    refreshToken.belongsTo(models.auth_users, { foreignKey: 'auth_user_id' });
  };

  return refreshToken;
};
