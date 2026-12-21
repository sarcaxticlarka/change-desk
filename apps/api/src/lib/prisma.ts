import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient();
export type Db = PrismaClient;
/** Transaction client type, for services that run inside `prisma.$transaction`. */
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
