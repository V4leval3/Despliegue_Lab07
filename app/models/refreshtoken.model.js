// app/models/refreshtoken.model.js
export default (sequelize, Sequelize) => {
  const RefreshToken = sequelize.define("refresh_tokens", {
    token: {
      type: Sequelize.STRING,
      unique: true,
      allowNull: false,
    },
    expiryDate: {
      type: Sequelize.DATE,
      allowNull: false,
    },
  });

  return RefreshToken;
};
