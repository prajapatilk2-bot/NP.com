import { createHash } from "node:crypto";
import { registerDecorator, ValidationOptions } from "class-validator";

export const CUSTOMER_PASSWORD_MESSAGE = "Password must be at least 8 characters and contain uppercase, lowercase, number, and special character.";
export const ADMIN_PASSWORD_MESSAGE = "Admin password must be at least 12 characters and contain uppercase, lowercase, number, and special character.";
export const PASSWORD_COMPLEXITY = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/;
export const CUSTOMER_PASSWORD = { min: 8, max: 128 };
export const ADMIN_PASSWORD = { min: 12, max: 128 };

/** bcrypt only reads 72 bytes: longer passwords are SHA-256 pre-hashed (base64 = 44 chars) so no tail is silently ignored. */
export const prehash = (pw: string): string => (Buffer.byteLength(pw, "utf8") > 72 ? createHash("sha256").update(pw).digest("base64") : pw);

// In-memory list of very common passwords (lower-cased, exact match). TODO: swap for the full top-1000 list from a vetted source.
const COMMON = new Set(
  `password password1 password12 password123 password1234 passw0rd p@ssw0rd p@ssword p@ssw0rd1 pa55word pa55w0rd 12345678 123456789 1234567890 12345 123456 1234567 qwerty qwerty123 qwertyuiop qwerty1 qwerty12 qwerty12345 abc123 abc12345 abcd1234 abcdefgh 111111 11111111 000000 00000000 123123 123321 654321 666666 7777777 88888888 987654321 987654 1q2w3e4r 1q2w3e4r5t 1qaz2wsx 1qazxsw2 zaq12wsx qazwsx qazwsxedc q1w2e3r4 q1w2e3r4t5 zxcvbnm zxcvbnm1 asdfghjk asdfghjkl asdf1234 asdfgh letmein letmein1 welcome welcome1 welcome123 welcome@123 admin admin1 admin123 admin1234 admin@123 admin@1234 administrator root toor changeme changeme123 default guest secret secret123 master master123 login login123 iloveyou iloveyou1 iloveu princess princess1 sunshine sunshine1 monkey monkey123 dragon dragon123 football football1 baseball baseball1 soccer hockey batman superman spiderman starwars pokemon naruto ninja shadow shadow1 michael michael1 jennifer jessica jordan23 charlie charlie1 daniel hunter hunter2 trustno1 whatever freedom flower flower1 hello hello123 hello1234 hellohello test test123 test1234 testing testing123 temp temp123 temporary user user123 demo demo123 sample qwe123 qwe12345 qweasd qweasdzxc zxcasdqwe 1qaz@wsx 1q2w3e 1q2w3e4 aa123456 aa12345678 a123456 a1234567 a12345678 abc@123 abc@1234 india india123 india@123 indian mumbai delhi bangalore krishna krishna123 radhe radhekrishna ganesh om123 jaishreeram shiva sairam saibaba mahadev ram123 iloveindia cricket cricket123 sachin sachin10 dhoni virat kohli rohit 9999999999 9876543210 0123456789 0987654321 123456a 123456abc 123abc 1234abcd abcd123 abcd@123 abcd@1234 nutropact nutropact123 nutropact@123 whey whey123 protein gym gym123 fitness fitness123 bodybuilding muscle strong supplement
password! password@123 password@1234 password#1 passw0rd! p@55w0rd p@$$w0rd p@$$word pass1234 pass@123 pass@1234 pass123 pass12345 pass word letmein123 welcome12 welcome@1 qwerty@123 qwerty@1234 qwerty!@# qwertyui qwertyuiop123 iloveyou123 iloveyou! monkey1 dragon1 master1 sunshine123 princess123 football123 baseball123 superman1 batman1 trustno1! 1234qwer 1234qwerasdf 12341234 123456789a 123456789q 12345678a 12345678q 1111111111 2222222222 11223344 112233 121212 123123123 159753 147258369 147852 258456 789456 789456123 951753 369258147 computer computer1 internet internet1 service server server123 system system123 mypassword mypassword1 mypass mypass123 newpassword newpass new123 old123 default123 access access1 access14 matrix cheese chocolate coffee cookie summer winter spring autumn january february march april may2000 june july august september october november december monday tuesday wednesday thursday friday saturday sunday`
    .split(/\s+/),
);

export const isCommonPassword = (pw: string): boolean => COMMON.has(pw.toLowerCase());

/** class-validator decorator: rejects passwords on the common list. */
export function NotCommonPassword(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: "notCommonPassword", target: object.constructor, propertyName, options: { message: "Password is too common. Choose a less guessable password.", ...options },
      validator: { validate: (v: unknown) => typeof v === "string" && !isCommonPassword(v) },
    });
}
