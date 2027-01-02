import { describe, expect, it } from "vitest";
import { augmentedLatex, LARGEST_MATRIX, matrixLatex, sizedMatrix } from "@/lib/notation/matrices";

describe("matrices of any size", () => {
  it("writes every cell as a slot to fill", () => {
    expect(matrixLatex(2, 3)).toBe("\\begin{pmatrix}#?&#?&#?\\\\#?&#?&#?\\end{pmatrix}");
    expect(matrixLatex(1, 2, "square", (r, c) => `${r}${c}`)).toBe("\\begin{bmatrix}00&01\\end{bmatrix}");
    expect(matrixLatex(1, 1, "bars", () => "a")).toBe("\\begin{vmatrix}a\\end{vmatrix}");
  });
  it("sets the last column of an augmented matrix apart", () =>
    expect(augmentedLatex(2, 3, (r, c) => `${r}${c}`)).toBe("\\left[\\begin{array}{cc|c}00&01&02\\\\10&11&12\\end{array}\\right]"));
  it("keeps to sizes that can be used", () => {
    const rows = (latex: string) => latex.split("\\\\").length;
    expect(rows(matrixLatex(1000, 1))).toBe(LARGEST_MATRIX);
    expect(rows(matrixLatex(0, 1))).toBe(1);
  });
  it("reads a size in the name", () => {
    expect(sizedMatrix("matrix3x4")).toEqual({ name: "3 by 4 matrix", latex: matrixLatex(3, 4) });
    expect(sizedMatrix("bmatrix2\\times3")?.latex).toBe(matrixLatex(2, 3, "square"));
    expect(sizedMatrix("vmatrix33")?.latex).toBe(matrixLatex(3, 3, "bars"));
    for (const other of ["matrix0x4", "matrix3", "sum3x4", "matrix"]) expect(sizedMatrix(other)).toBeNull();
  });
});
