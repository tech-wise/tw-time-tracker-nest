// Purpose: Hash and verify passwords with Argon2id.
// Boundary: equalize exists so a missing account costs the same as a real verification. It does not check a user.
import { Injectable, OnModuleInit } from "@nestjs/common";
import argon2 from "argon2";
import { PasswordHasher } from "../domain/ports";

@Injectable()
export class Argon2PasswordHasher extends PasswordHasher implements OnModuleInit {
  private dummyHash = "";

  async onModuleInit(): Promise<void> {
    this.dummyHash = await argon2.hash("timing-equalization", { type: argon2.argon2id });
  }

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  async verify(passwordHash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(passwordHash, plain);
    } catch {
      return false;
    }
  }

  // Verifies against a dummy hash so the caller spends the same time as a real check.
  async equalize(plain: string): Promise<void> {
    await this.verify(this.dummyHash, plain);
  }
}
