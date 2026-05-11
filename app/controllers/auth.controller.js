import db from "../models/index.js";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import authConfig from "../config/auth.config.js";
import crypto from "crypto";

const { user: User, role: Role, refreshToken: RefreshToken } = db;

const createAccessToken = (userId) => {
  return jwt.sign({ id: userId }, authConfig.secret, {
    expiresIn: authConfig.jwtExpiration,
  });
};

const createRefreshToken = async (userId) => {
  const expiryDate = new Date();
  expiryDate.setSeconds(expiryDate.getSeconds() + authConfig.jwtRefreshExpiration);

  const refreshToken = await RefreshToken.create({
    token: crypto.randomUUID(),
    userId,
    expiryDate,
  });

  return refreshToken.token;
};

export const signup = async (req, res) => {
  try {
    const { username, email, password, roles } = req.body;

    const hashedPassword = await bcrypt.hash(password, 8);

    const user = await User.create({
      username,
      email,
      password: hashedPassword,
    });

    const selectedRoles = roles && roles.length ? roles : ["user"];
    const userRoles = await Role.findAll({ where: { name: selectedRoles } });

    await user.setRoles(userRoles);

    res.status(201).json({ message: "User registered successfully!" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const signin = async (req, res) => {
  try {
    const { username, password } = req.body;

    const user = await User.findOne({
      where: { username },
      include: { model: Role, as: "roles" },
    });

    if (!user) {
      return res.status(404).json({ message: "User Not found." });
    }

    const passwordIsValid = await bcrypt.compare(password, user.password);

    if (!passwordIsValid) {
      return res.status(401).json({
        accessToken: null,
        message: "Invalid Password!",
      });
    }

    const token = createAccessToken(user.id);
    const refreshToken = await createRefreshToken(user.id);

    const authorities = user.roles.map((role) => `ROLE_${role.name.toUpperCase()}`);

    res.status(200).json({
      id: user.id,
      username: user.username,
      email: user.email,
      roles: authorities,
      accessToken: token,
      refreshToken,
      expiresIn: authConfig.jwtExpiration,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const refreshToken = async (req, res) => {
  const { refreshToken: requestToken } = req.body;

  if (!requestToken) {
    return res.status(403).json({ message: "Refresh token is required!" });
  }

  try {
    const savedToken = await RefreshToken.findOne({
      where: { token: requestToken },
      include: {
        model: User,
        as: "user",
        include: { model: Role, as: "roles" },
      },
    });

    if (!savedToken) {
      return res.status(403).json({ message: "Refresh token is not in database!" });
    }

    if (savedToken.expiryDate.getTime() < new Date().getTime()) {
      await RefreshToken.destroy({ where: { id: savedToken.id } });

      return res.status(403).json({
        message: "Refresh token was expired. Please sign in again.",
      });
    }

    const user = savedToken.user;
    const accessToken = createAccessToken(user.id);
    const authorities = user.roles.map((role) => `ROLE_${role.name.toUpperCase()}`);

    return res.status(200).json({
      id: user.id,
      username: user.username,
      email: user.email,
      roles: authorities,
      accessToken,
      refreshToken: requestToken,
      expiresIn: authConfig.jwtExpiration,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const signout = async (req, res) => {
  const { refreshToken: requestToken } = req.body;

  if (!requestToken) {
    return res.status(400).json({ message: "Refresh token is required!" });
  }

  try {
    await RefreshToken.destroy({ where: { token: requestToken } });

    return res.status(200).json({ message: "Signout successful!" });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};