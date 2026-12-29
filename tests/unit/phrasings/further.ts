import { figureIn, isOnGraph, type Row } from "./run";

const VECTORS = ["a = (1, 2, 3)", "b = (4, 5, 6)"];
const POINTS = ["(1, 2)", "(4, 6)"];
const MATRIX = ["matrix 2, 1; 1, 2"];
const vector = (operation: string): Row["means"] => ({ do: "vector", operation });
const matrix = (operation: string): Row["means"] => ({ do: "matrix", operation });
const complex = (operation: string): Row["means"] => ({ do: "complex", operation });
export const FURTHER: Row[] = [
  {
    id: "dot product", given: VECTORS, means: vector("dot"), gives: "=32",
    say: `find the dot product
      dot product
      a dot b
      what is a dot b
      find a dot b
      scalar product of these
      what's the dot product of these two
      work out the scalar product
      dot these together
      dot product of a and b
      the scalar product please
      take the dot product
      calculate the dot product
      find the dot product of (1, 2, 3) and (4, 5, 6)
      dot (1, 2, 3) with (4, 5, 6)
      find the scalar product of a and b`,
  },
  {
    id: "cross product", given: VECTORS, means: vector("cross"), gives: "(-3,6,-3)",
    say: `find the cross product
      cross product
      vector product of these
      a cross b
      find a cross b
      what's the cross product of these two
      work out the vector product
      cross these together
      cross product of a and b
      take the cross product
      calculate the cross product
      find the cross product of (1, 2, 3) and (4, 5, 6)
      cross (1, 2, 3) with (4, 5, 6)
      find a vector perpendicular to both
      the vector product please`,
  },
  {
    id: "magnitude", given: ["(3, 4)"], means: vector("magnitude"), gives: "=5",
    say: `find the magnitude
      how long is this vector
      what's its length
      length of the vector
      magnitude of (3, 4)
      find its magnitude
      find the length of (3, 4)
      how long is it
      what is the magnitude
      size of the vector
      work out the magnitude of this vector
      norm of this
      find the norm
      calculate its length
      what's the length of this vector
      magnitude please
      how big is this vector
      find the modulus of the vector`,
  },
  {
    id: "unit vector", given: ["(3, 4)"], means: vector("unit"), gives: "\\left(\\frac{3}{5},\\frac{4}{5}\\right)",
    say: `find the unit vector
      normalise this
      unit vector in this direction
      normalise it
      unit vector of (3, 4)
      what's the unit vector
      make this a unit vector
      find a unit vector in the same direction
      normalize the vector
      unit vector please
      find the direction as a unit vector
      turn this into a unit vector
      get the unit vector
      give me the unit vector
      what is the unit vector here
      find a vector of length 1 in this direction`,
  },
  {
    id: "angle between vectors", means: vector("angle"), given: ["(1, 0)", "(1, 1)"], gives: "\\theta=\\frac{\\pi}{4}",
    say: `find the angle between them
      what's the angle between these
      angle between the vectors
      how big is the angle between these two
      angle between (1, 0) and (1, 1)
      work out the angle between them
      what angle do they make
      what angle is between the vectors
      find the angle these two make
      calculate the angle between these vectors
      angle between these please
      the angle between the two vectors
      find the angle from one to the other
      size of the angle between them
      angel between them`,
  },
  {
    id: "distance", given: POINTS, means: vector("distance"), gives: "d=5",
    say: `find the distance between them
      how far apart are they
      how far is it from (1, 2) to (4, 6)
      distance between (1, 2) and (4, 6)
      what's the distance between these
      distance from (1, 2) to (4, 6)
      how far apart are these points
      length of the line between these points
      work out the distance between the points
      find the length of the line joining them
      how far is one from the other
      calculate the distance
      find the distance between these two points
      what is the distance from one to the other
      distnace between them
      length of the line from (1, 2) to (4, 6)`,
  },
  {
    id: "midpoint", given: POINTS, means: vector("midpoint"), gives: "\\left(\\frac{5}{2},4\\right)",
    say: `find the midpoint
      what's halfway between them
      midpoint of (1, 2) and (4, 6)
      halfway point
      which point is in the middle
      find the point halfway between these
      middle of the line joining them
      what is the midpoint of these
      mid point please
      work out the midpoint
      point half way between (1, 2) and (4, 6)
      find the middle point
      what point is exactly between them
      centre of the line between them
      midpiont of these`,
  },
  {
    id: "determinant", given: MATRIX, means: matrix("determinant"), gives: "=3",
    say: `find the determinant
      what is the determinant
      det of this
      determinant please
      work out the determinant
      calculate the determinant of this matrix
      det
      find det
      what's its determinant
      determinant of the matrix
      get the determinant
      compute the determinant
      evaluate the determinant
      find the determinant of matrix 2, 1; 1, 2
      determinent of this`,
  },
  {
    id: "inverse", given: MATRIX, means: matrix("inverse"), gives: "\\frac{2}{3}",
    say: `find the inverse
      what is the inverse
      invert this
      invert the matrix
      inverse please
      work out the inverse
      calculate the inverse of this matrix
      find the inverse matrix
      inverse of this
      what's its inverse
      get the inverse
      compute the inverse
      find a matrix that undoes this
      inverse of the matrix
      inverce of this matrix`,
  },
  {
    id: "eigenvalues", given: MATRIX, means: matrix("eigenvalues"), gives: ["\\lambda=3", "\\lambda=1"],
    say: `find the eigenvalues
      what are the eigenvalues
      eigenvalues please
      eigen values
      work out the eigenvalues
      calculate the eigenvalues of this matrix
      find its eigenvalues
      what are its eigenvalues
      find the characteristic values
      get the eigenvalues
      eigenvalues of this
      compute the eigenvalues
      find lambda for this matrix
      eigenvalues of the matrix
      eigenvaules of this`,
  },
  {
    id: "eigenvectors", given: MATRIX, means: matrix("eigenvectors"), gives: "\\lambda=3:",
    say: `find the eigenvectors
      what are the eigenvectors
      eigenvectors please
      eigen vectors
      work out the eigenvectors
      calculate the eigenvectors of this matrix
      find its eigenvectors
      what are its eigenvectors
      get the eigenvectors
      eigenvectors of this
      compute the eigenvectors
      eigenvectors of the matrix
      which vectors keep their direction
      show me the eigenvectors
      eigenvecters of this`,
  },
  {
    id: "transpose", given: ["matrix 1, 2; 3, 4"], means: matrix("transpose"), gives: "\\begin{pmatrix}1&3\\\\2&4\\end{pmatrix}",
    say: `transpose it
      find the transpose
      swap the rows and columns
      what is the transpose
      transpose this matrix
      transpose
      turn the rows into columns
      get the transpose
      flip the rows and columns
      work out the transpose
      transpose of this
      swap rows with columns
      write down the transpose
      make the rows columns
      find its transpose
      transpoze this`,
  },
  {
    id: "modulus", given: ["3 + 4i"], means: complex("modulus"), gives: "=5",
    say: `find the modulus
      modulus of 3 + 4i
      what's the modulus
      find its modulus
      absolute value of this
      how far is it from the origin
      magnitude of this complex number
      modulus please
      work out the modulus
      size of this complex number
      calculate the modulus of the complex number
      mod of this
      what is its absolute value
      what's the absolute value of it
      get the modulus
      modulous of this`,
  },
  {
    id: "argand diagram", given: ["3 + 4i"], means: { do: "graph" }, gives: isOnGraph("3+4i"),
    say: `plot this
      show it on an argand diagram
      plot it on an argand diagram
      draw an argand diagram
      argand diagram please
      argand diagram of 3 + 4i
      plot this on the complex plane
      show this in the complex plane
      plot the complex number
      graph this complex number
      where is it on the argand diagram
      sketch 3 + 4i on an argand diagram
      mark 3 + 4i on an argand diagram
      plot the point 3 + 4i
      represent it on an argand diagram
      can you plot this complex number
      draw it on the complex plane`,
  },
  {
    id: "named complex number", given: ["z = 3 + 4i"], means: { do: "graph" }, gives: isOnGraph("z=3+4i"),
    say: `plot z
      plot this
      graph z
      draw z
      show z on an argand diagram
      plot z on an argand diagram
      draw z on the complex plane
      sketch z on an argand diagram
      plot z = 3 + 4i
      graph z = 3 + 4i
      represent z on an argand diagram
      argand diagram of z
      plot the complex number z
      show the complex number z on an argand diagram
      draw an argand diagram`,
  },
  {
    id: "locus", given: ["|z - 1| = 2"], means: { do: "graph" }, gives: isOnGraph("|z-1|=2"),
    say: `draw this locus
      plot the locus
      sketch the locus
      sketch the locus on an argand diagram
      show the locus
      draw the locus of |z - 1| = 2
      sketch the locus |z - 1| = 2 on an argand diagram
      plot |z - 1| = 2
      draw |z - 1| = 2
      graph this
      what does this locus look like
      locus of |z - 1| = 2
      find the locus
      plot this on an argand diagram
      show me the locus please`,
  },
  {
    id: "argument", given: ["1 + i"], means: complex("argument"), gives: "=\\frac{\\pi}{4}",
    say: `find the argument
      argument of 1 + i
      what's the argument
      what angle does it make with the real axis
      find its argument
      arg of this
      argument please
      work out the argument
      find arg z
      calculate the argument of the complex number
      what is the argument of this complex number
      find the angle of this complex number
      get the argument
      the principal argument
      what is arg of 1 + i`,
  },
  {
    id: "conjugate", given: ["3 + 4i"], means: complex("conjugate"), gives: "=3-4i",
    say: `find the conjugate
      complex conjugate of 3 + 4i
      what's the conjugate
      find the complex conjugate
      conjugate this
      conjugate please
      work out the conjugate
      what is its complex conjugate
      get the conjugate
      z star
      find z bar
      conjugate of this
      write down the complex conjugate
      take the conjugate
      flip the sign of the imaginary part
      cojugate of this`,
  },
  {
    id: "polar form", given: ["1 + i"], means: complex("polar-form"), gives: "\\sqrt{2}\\left(\\cos",
    say: `write it in polar form
      convert to polar form
      put it in modulus argument form
      polar form
      what is this in polar form
      express this in polar form
      change it to polar form
      turn this into polar form
      give the polar form
      modulus-argument form please
      convert this to mod arg form
      write 1 + i in polar form
      find the polar form
      show it in polar form
      express in modulus-argument form
      write this in terms of r and theta`,
  },
  {
    id: "volume of a solid", given: ["draw a cone with radius 3 and height 5"], means: { do: "measure", of: ["volume"] }, gives: "=15\\pi",
    say: `find the volume
      what is the volume of the cone
      volume of the cone
      what's its volume
      work out the volume of this
      calculate the volume of the cone
      how much does the cone hold
      how much water would it hold
      how much space does it take up
      how much space is inside the cone
      what is the capacity of the cone
      tell me the volume
      can you work out the volume of the solid
      give me the volume of this shape
      what volume does it have
      find the voulme of the cone
      i need the volume of this cone`,
  },
  {
    id: "surface area of a solid", given: ["draw a cylinder with radius 2 and height 5"], means: { do: "measure", of: ["surface"] }, gives: "=28\\pi",
    say: `find the surface area
      what is the surface area of the cylinder
      surface area of the cylinder
      what's its surface area
      work out the surface area of this
      calculate the total surface area
      how much paper would you need to wrap it
      how much paint would cover it
      what is the area of the surface
      tell me the surface area
      can you work out the surface area of the solid
      give me the surface area of this shape
      find its total surface area
      whats the surface area of this cylinder
      find the suface area
      i need the surface area of the cylinder`,
  },
  {
    id: "area of a cross-section", given: ["draw a cylinder with radius 2 and height 5 cut in half"], means: { do: "measure", of: ["section"] }, gives: "=4\\pi",
    say: `find the area of the cross section
      what is the cross sectional area
      area of the cross-section
      what's the area of the cut
      work out the cross sectional area
      calculate the area of the cross section
      find the cross sectional area of the cylinder
      how big is the cross section
      tell me the area of the slice
      give me the cross sectional area
      what is the area of the cross section of the cylinder
      find the area of the cut surface
      can you find the cross sectional area
      whats the cross section area
      get the area of the cross section`,
  },
  {
    id: "drawing a solid", means: { do: "solid", shape: "cylinder" }, 
    gives: (page) => { const figure = figureIn(page); return figure?.kind === "solid" && figure.shape === "cylinder" && figure.radius === 2 && figure.height === 5; },
    say: `draw a cylinder with radius 2 and height 5
      a cylinder with radius 2 and height 5
      make a cylinder of radius 2 and height 5
      create a cylinder with radius 2 and height 5
      show me a cylinder with radius 2 and height 5
      give me a cylinder with radius 2 and height 5
      draw me a cylinder radius 2 height 5
      sketch a cylinder with height 5 and radius 2
      can you draw a cylinder with radius 2 and height 5
      i want a cylinder with radius 2 and height 5
      build a cylinder with radius 2 and height 5
      find the volume of a cylinder with radius 2 and height 5
      what is the surface area of a cylinder with radius 2 and height 5
      volume of a cylinder radius 2 height 5
      draw a cylinder whose radius is 2 and whose height is 5
      draw a cylinder with diameter 4 and height 5
      draw a cylinder 5 tall with radius 2`,
  },
];
